import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 创建项目后进入首层项目总览；旧图纸识别地址重定向到同楼层总览。API 全部模拟。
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
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  const actor = { userId: 'MOCK-CREATOR', username: 'creator', displayName: '创建人', role: 'DEALER', workspaceType: 'DEALER' }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: actor } }))
  const projects = []
  const creates = []
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond(projects)
    if (path === '/api/v1/office/projects' && request.method() === 'POST') {
      const body = request.postDataJSON()
      creates.push(body)
      const project = {
        projectId: 'OPRJ-CREATED', name: body.name, customerRequirements: body.customerRequirements, requirementsRevision: 1,
        leader: { ...actor, displayName: actor.displayName, role: 'LEADER', permissions: ['READ', 'EDIT'] },
        collaborators: [], referenceImages: [],
        floors: body.floors.map((floor, index) => ({
          projectId: 'OPRJ-CREATED', floorId: `OFLR-NEW-${index + 1}`, name: floor.name, sortOrder: index + 1, referenceImages: [],
        })),
      }
      projects.push(project)
      return respond(project)
    }
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path.includes('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/canvas')) return respond(null)
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(baseUrl + '/workspace/project-bench', { waitUntil: 'networkidle' })
  await page.getByTestId('project-create-restore').click()
  const sidebar = page.getByTestId('project-create-sidebar')
  await sidebar.waitFor()
  await sidebar.getByPlaceholder('例如：深圳 XX 集团总部办公').fill('创建后进入总览')
  await sidebar.getByPlaceholder('例如：1F, 2F, 7~9F, 11F').fill('2F')
  await sidebar.getByRole('button', { name: '添加楼层', exact: true }).click()
  await sidebar.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/workspace/project-bench'
    && url.searchParams.get('view') === 'overview' && url.searchParams.get('floorId') === 'OFLR-NEW-1')
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(creates.length, 1)
  assert.deepEqual(creates[0].floors, [{ name: '1F' }, { name: '2F' }])
  assert.equal(await page.getByTestId('drawing-workbench-floor').count(), 0, '创建后不进入旧图纸识别页')
  const floorNav = page.getByRole('navigation', { name: '项目总览楼层' })
  await floorNav.waitFor()
  assert.deepEqual((await floorNav.getByRole('link').allTextContents()).map(text => text.trim()), ['1F', '2F'], '创建的项目楼层完整显示')
  assert.equal(await floorNav.getByRole('link', { name: '1F', exact: true }).getAttribute('aria-current'), 'page', '当前选中首个创建楼层')

  await page.goto(baseUrl + '/workspace/project-bench?floorId=OFLR-NEW-1')
  await page.waitForURL(url => url.pathname === '/workspace/project-bench'
    && url.searchParams.get('view') === 'overview' && url.searchParams.get('floorId') === 'OFLR-NEW-1')
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('drawing-workbench-floor').count(), 0, '旧 ?floorId= 地址不再渲染图纸识别页')

  await page.goto(baseUrl + '/workspace/project-bench?view=drawing&floorId=OFLR-NEW-2')
  await page.waitForURL(url => url.pathname === '/workspace/project-bench'
    && url.searchParams.get('view') === 'overview' && url.searchParams.get('floorId') === 'OFLR-NEW-2')
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(await page.getByTestId('drawing-workbench-floor').count(), 0, '旧 view=drawing 地址不再渲染图纸识别页')

  await page.goto(baseUrl + '/workspace/project-bench?view=drawing')
  await page.waitForURL(url => url.pathname === '/workspace/project-bench' && !url.searchParams.has('view') && !url.searchParams.has('floorId'))
  assert.equal(await page.getByTestId('project-bench-overview').count(), 0, '无楼层旧地址回到项目列表')
  assert.deepEqual(errors, [])
  console.log('创建项目进入总览与旧图纸地址重定向回归通过（模拟 API）。')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    const exited = once(app, 'exit')
    app.kill('SIGTERM')
    await exited
  }
}
