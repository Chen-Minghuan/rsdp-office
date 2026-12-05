import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 系统管理员巡查 UI 回归：独立端口 + 模拟 API。
// 覆盖：默认全部工作区、工作区筛选、所属工作区列、总览只读标识、报价页只读提示与确认入口关闭。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://127.0.0.1:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
try {
  let up = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { up = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(up, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

  const admin = { userId: 'ADMIN-1', username: 'admin', displayName: '系统管理员', role: 'ADMIN' }
  const project = (suffix, workspaceId, workspaceName) => ({
    projectId: `OPRJ-${suffix}`, name: '同名项目', workspaceId, workspaceName, auditView: true, status: 'DESIGNING',
    leader: { userId: `LEAD-${suffix}`, username: `lead${suffix}`, displayName: `负责人${suffix}`, role: 'LEADER', permissions: ['READ'] },
    collaborators: [], referenceImages: [], floors: [
      { floorId: `OFLR-${suffix}`, projectId: `OPRJ-${suffix}`, name: '一层', sortOrder: 0, referenceImages: [] },
    ],
  })
  const projects = [project('A', 'WS-A', '工作区甲'), project('B', 'WS-B', '工作区乙')]

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: admin } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond(projects)
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') return respond([])
    if (path.endsWith('/quotation/latest') || path.endsWith('/quotation/latest-record')) return respond(null)
    if (path.endsWith('/canvas')) return respond(null)
    if (path.endsWith('/cart')) return respond([])
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(`${baseUrl}/workspace/project-bench`, { waitUntil: 'networkidle' })
  const workspaceFilter = page.getByLabel('按工作区筛选')
  await workspaceFilter.waitFor()
  const projectEntries = page.getByRole('button', { name: '进入项目 同名项目' })
  assert.equal(await projectEntries.count(), 2, '默认应显示全部工作区的项目')
  assert.ok(await page.getByRole('columnheader', { name: '所属工作区' }).isVisible(), '巡查列表应显示所属工作区列')
  assert.ok(await page.getByRole('cell', { name: '工作区甲' }).isVisible(), '应显示第一工作区名称')
  assert.ok(await page.getByRole('cell', { name: '工作区乙' }).isVisible(), '应显示第二工作区名称')

  await workspaceFilter.selectOption('WS-A')
  assert.equal(await projectEntries.count(), 1, '按工作区筛选后只显示该工作区项目')

  await projectEntries.first().click()
  await page.locator('[data-testid="project-bench-overview"]').waitFor()
  await page.getByText('只读查看').first().waitFor()
  assert.equal(await page.getByRole('button', { name: '设置汇报提案日期' }).count(), 0, '只读视图不得显示提案日期设置')

  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByText(/管理员巡查视图，不能确认、调整或导出报价/).waitFor()
  assert.equal(await page.getByRole('button', { name: '确认报价' }).count(), 0, '只读视图不得显示确认报价入口')
  assert.deepEqual(errors, [])
  console.log('Admin audit E2E passed: workspace filter, workspace column, read-only overview and quotes.')
} finally {
  await browser?.close()
  app.kill()
}
