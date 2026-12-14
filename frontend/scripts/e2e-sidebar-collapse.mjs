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
  async function assertNoCollapseControls() {
    assert.equal(await toggle.count(), 0, '非项目清单页面不得显示收起按钮')
    assert.equal(await handle.count(), 0, '非项目清单页面不得显示展开按钮')
    assert.equal(await mainPadding(), '0px', '其他页面不得为项目导航按钮预留左侧空白')
  }
  for (const path of ['/products', '/workspace/project-bench', '/canvas', '/canvas?mode=design&view=products']) {
    await page.goto(baseUrl + path, { waitUntil: 'networkidle' })
    await sidebar.waitFor()
    await assertNoCollapseControls()
    assert.equal(await sidebarWidth(), 176, `${path} 应保持正常展开侧栏`)
  }

  await page.goto(baseUrl + '/proposal', { waitUntil: 'networkidle' })
  await handle.waitFor()
  assert.equal(await sidebarWidth(), 0, '项目清单进入时项目导航应默认收起')
  assert.equal(await mainPadding(), '0px', '横向导航按钮不得占用竖条空间')
  const collapsedHandleBox = await handle.boundingBox()
  assert.ok(collapsedHandleBox && collapsedHandleBox.width > collapsedHandleBox.height, '项目清单展开按钮应横向摆放')
  assert.equal(await handle.evaluate(element => getComputedStyle(element).writingMode), 'horizontal-tb', '项目导航文字不得竖排')
  assert.equal(await handle.evaluate(element => Boolean(element.closest('[data-testid="workspace-topbar"]'))), true,
    '项目导航展开按钮应位于顶栏 RSDP 下方')
  assert.equal(await page.locator('.proposal-context-row').count(), 0, '项目清单标题上方不应再保留上下文行')
  assert.equal(await page.locator('.proposal-eyebrow').count(), 0, '项目清单不应重复显示项目与楼层标签')
  assert.equal(await page.locator('.proposal-heading').evaluate(element => getComputedStyle(element).paddingLeft), '28px',
    '项目清单标题应右移 28px 留出左边距')
  assert.equal(await toggle.count(), 0, '导航收起时不显示侧栏内的收起按钮')
  await page.reload({ waitUntil: 'networkidle' })
  await handle.waitFor()
  assert.equal(await sidebarWidth(), 0, '刷新项目清单后仍应默认收起')
  assert.equal(await page.evaluate(() => localStorage.getItem('rsdp-office:sidebar-collapsed')), null, '收起状态不写入本地存储')

  await handle.click()
  await toggle.waitFor()
  assert.equal(await sidebarWidth(), 176, '项目清单可手动展开项目导航')
  const expandedToggleBox = await toggle.boundingBox()
  assert.ok(expandedToggleBox && expandedToggleBox.width > expandedToggleBox.height, '收起导航按钮也应横向摆放')
  await toggle.click()
  await handle.waitFor()
  assert.equal(await sidebarWidth(), 0, '项目清单可再次收起项目导航')

  await page.goto(baseUrl + '/products', { waitUntil: 'networkidle' })
  await assertNoCollapseControls()
  assert.equal(await sidebarWidth(), 176, '离开项目清单后应恢复正常侧栏')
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
  assert.equal(await sidebarWidth(), 320, '向右拖动最大只能到 320px')
  await dragSidebar(-1000)
  assert.equal(await sidebarWidth(), 176, '向左拖动最小就是默认 176px')
  await dragSidebar(80)
  assert.equal(await sidebarWidth(), 256)
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await sidebarWidth(), 256, '刷新后应记住上次拖拽宽度')
  await assertNoCollapseControls()
  await page.goto(baseUrl + '/proposal', { waitUntil: 'networkidle' })
  await handle.waitFor()
  assert.equal(await sidebarWidth(), 0, '重新进入项目清单仍默认收起')
  await handle.click()
  await toggle.waitFor()
  assert.equal(await sidebarWidth(), 256, '项目清单展开后沿用上次侧栏宽度')

  assert.deepEqual(errors, [])
  console.log('Sidebar navigation passed: proposal-only default collapsed horizontal controls, normal sidebars elsewhere and remembered width')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
