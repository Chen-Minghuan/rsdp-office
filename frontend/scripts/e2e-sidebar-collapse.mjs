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

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'DEALER' },
  } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId: 'PROJECT-SIDEBAR', name: '侧栏测试项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
      collaborators: [], referenceImages: [], floors: [{ projectId: 'PROJECT-SIDEBAR', floorId: 'FLOOR-SIDEBAR', name: '1F', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/projects/budgets') return ok({})
    if (path === '/api/v1/products/capabilities') return ok({ managed: true })
    if (path === '/api/v1/products/page') return ok({ rows: [], total: 0, catalogTotal: 0, activeTotal: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse') return ok({ rows: [], total: 0, catalogTotal: 0, localTotal: 0 })
    if (path === '/api/v1/products/browse/facets') return ok({ categories: [], colors: [], tags: [], suppliers: [], priceBands: [] })
    if (path === '/api/v1/office/products') return ok([])
    return ok([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/products', { waitUntil: 'networkidle' })

  const sidebar = page.getByTestId('app-sidebar')
  await sidebar.waitFor()
  const sidebarWidth = () => page.evaluate(() => Math.round(document.querySelector('[data-testid="app-sidebar"]').getBoundingClientRect().width))
  const mainPadding = () => page.evaluate(() => getComputedStyle(document.querySelector('main')).paddingLeft)
  const toggle = page.getByTestId('sidebar-collapse-toggle')
  const handle = page.getByTestId('sidebar-expand-handle')
  const topbarContext = page.getByTestId('workspace-topbar-context')
  const topbar = page.getByTestId('workspace-topbar')
  async function assertNoCollapseControls() {
    assert.equal(await toggle.count(), 0, '非全案清单页面不得显示收起按钮')
    assert.equal(await handle.count(), 0, '顶栏与页面不得显示项目导航展开按钮')
    assert.equal(await topbarContext.count(), 0, '顶栏不得显示项目/楼层上下文行')
    assert.equal(await mainPadding(), '0px', '其他页面不得为项目导航按钮预留左侧空白')
  }
  for (const path of ['/products', '/workspace/project-bench', '/canvas', '/canvas?mode=design&view=products']) {
    await page.goto(baseUrl + path, { waitUntil: 'networkidle' })
    await sidebar.waitFor()
    await assertNoCollapseControls()
    assert.equal(await sidebarWidth(), 340, `${path} 应保持正常展开侧栏`)
  }

  await page.goto(baseUrl + '/proposal', { waitUntil: 'networkidle' })
  await page.locator('.proposal-page').waitFor()
  assert.equal(await sidebarWidth(), 0, '全案清单进入时项目导航应默认收起')
  assert.equal(await mainPadding(), '0px', '横向导航按钮不得占用竖条空间')
  await assertNoCollapseControls()
  assert.equal(await topbar.getByRole('button', { name: /查看空间模板/ }).count(), 0, '顶栏不得再提供空间模板入口')
  assert.equal(await page.locator('.proposal-context-row').count(), 0, '全案清单标题上方不应再保留上下文行')
  assert.equal(await page.locator('.proposal-eyebrow').count(), 0, '全案清单不应重复显示项目与楼层标签')
  assert.equal(await page.locator('.proposal-heading').evaluate(element => getComputedStyle(element).paddingLeft), '28px',
    '全案清单标题应右移 28px 留出左边距')
  assert.equal(await toggle.count(), 0, '导航收起时不显示侧栏内的收起按钮')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.proposal-page').waitFor()
  assert.equal(await sidebarWidth(), 0, '刷新全案清单后仍应默认收起')
  await assertNoCollapseControls()
  assert.equal(await page.evaluate(() => localStorage.getItem('rsdp-office:sidebar-collapsed')), null, '收起状态不写入本地存储')

  await page.goto(baseUrl + '/products', { waitUntil: 'networkidle' })
  await sidebar.waitFor()
  await assertNoCollapseControls()
  assert.equal(await sidebarWidth(), 340, '离开全案清单后应恢复正常侧栏')
  const resizeHandle = page.getByTestId('sidebar-resize-handle')
  async function dragSidebar(offsetX) {
    const box = await resizeHandle.boundingBox()
    assert.ok(box, '侧栏拖拽把手应可定位')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + offsetX, box.y + box.height / 2)
    await page.mouse.up()
  }

  await dragSidebar(1000)
  assert.equal(await sidebarWidth(), 400, '向右拖动最大只能到 400px')
  await dragSidebar(-1000)
  assert.equal(await sidebarWidth(), 240, '向左拖动最小就是 240px')
  await dragSidebar(80)
  assert.equal(await sidebarWidth(), 320)
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await sidebarWidth(), 320, '刷新后应记住上次拖拽宽度')
  await assertNoCollapseControls()
  await page.goto(baseUrl + '/proposal', { waitUntil: 'networkidle' })
  await page.locator('.proposal-page').waitFor()
  assert.equal(await sidebarWidth(), 0, '重新进入全案清单仍默认收起')
  await assertNoCollapseControls()
  await page.goto(baseUrl + '/products', { waitUntil: 'networkidle' })
  await sidebar.waitFor()
  assert.equal(await sidebarWidth(), 320, '离开全案清单后沿用上次侧栏宽度')
  await assertNoCollapseControls()

  assert.deepEqual(errors, [])
  console.log('Sidebar navigation passed: proposal-only default collapsed without expand handle, normal sidebars elsewhere and remembered width')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
