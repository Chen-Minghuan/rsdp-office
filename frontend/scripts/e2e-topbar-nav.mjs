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

const project = {
  projectId: 'PROJECT-NAV',
  name: '导航测试项目',
  customerRequirements: '',
  requirementsRevision: 1,
  leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
  collaborators: [],
  referenceImages: [],
  floors: [{ projectId: 'PROJECT-NAV', floorId: 'FLOOR-NAV', name: '1F', sortOrder: 1 }],
}
const canvas = {
  projectId: 'FLOOR-NAV', revision: 5, schemeToken: 'NAV-SCHEME', mode: 'overview', designZoneId: null, files: [], blank: false,
  objects: [
    { id: 'NAV-ROOM', kind: 'zone', name: '导航测试房间', zoneType: 'OPEN_OFFICE', x: 0, y: 0, w: 8000, h: 6000,
      reviewUnit: 'mm', evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', confirmed: true,
      reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' }, polygon: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]] },
    { id: 'NAV-DESK', kind: 'furniture', zoneId: 'NAV-ROOM', label: '办公桌', furnitureTemplateId: 'desk-straight-desk-only',
      productId: '', x: 2500, y: 2500, w: 1200, h: 600, rotation: 0, layoutConfirmed: true },
  ],
}

async function mockApi(context, role) {
  const dataEntry = role === 'DATA_ENTRY'
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200,
    data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role, workspaceId: dataEntry ? 'WORKSPACE-ENTRY' : undefined },
  } }))
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok(dataEntry ? [] : [project])
    if (path === '/api/v1/office/projects/budgets') return ok({})
    if (path === '/api/v1/office/projects/FLOOR-NAV/canvas') return ok(route.request().method() === 'GET' ? canvas : null)
    if (path === '/api/v1/products/capabilities') return ok({ managed: true })
    if (path === '/api/v1/products/page') return ok({ rows: [], total: 0, catalogTotal: 0, activeTotal: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse') return ok({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: dataEntry })
    if (path === '/api/v1/products/browse/facets') return ok({ categories: [], colors: [], tags: [], suppliers: [], priceBands: [] })
    if (path === '/api/v1/office/products') return ok([])
    if (path === '/api/v1/office/local-products') return ok({ canWrite: true, products: [], hasMore: false, onCount: 0, offCount: 0 })
    return ok([])
  })
}

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })

  // 普通工作区账号：6 项导航，图标在文字上方，顺序与改名符合要求。
  const workspaceContext = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  await mockApi(workspaceContext, 'DEALER')
  const page = await workspaceContext.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/products', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '商品库', exact: true }).waitFor()
  const nav = page.getByRole('navigation', { name: '主导航' })
  await page.waitForFunction(() => document.querySelectorAll('nav[aria-label="主导航"] a').length === 6)
  const links = nav.getByRole('link')
  const labels = await links.evaluateAll(elements => elements.map(element => element.textContent.trim()))
  assert.deepEqual(labels, ['产品库', '项目工作台', '空间编辑', '产品画布', '提案册', '全案清单'], '顶部导航顺序与文案')
  assert.equal(await nav.getByRole('link', { name: '项目清单', exact: true }).count(), 0, '旧导航名项目清单不得保留')
  for (const label of labels) {
    const link = nav.getByRole('link', { name: label, exact: true })
    assert.equal(await link.locator('svg').count(), 1, `${label} 入口应包含一个图标`)
    const layout = await link.evaluate(element => {
      const icon = element.querySelector('svg').getBoundingClientRect()
      const text = element.querySelector('span').getBoundingClientRect()
      return { iconBottom: icon.bottom, textTop: text.top, iconWidth: icon.width }
    })
    assert.ok(layout.iconWidth > 0, `${label} 图标应有尺寸`)
    assert.ok(layout.iconBottom <= layout.textTop + 1, `${label} 图标应在文字上方`)
  }
  const productsLink = nav.getByRole('link', { name: '产品库', exact: true })
  assert.equal(await productsLink.getAttribute('aria-current'), 'page', '产品库页应高亮产品库入口')
  const readUnderline = link => link.evaluate(element => {
    const style = getComputedStyle(element, '::after')
    const probe = document.createElement('span')
    probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim()
    document.body.append(probe)
    const accentColor = getComputedStyle(probe).color
    probe.remove()
    return { content: style.content, height: style.height, backgroundColor: style.backgroundColor, accentColor }
  })
  const activeUnderline = await readUnderline(productsLink)
  assert.notEqual(activeUnderline.content, 'none', '选中导航项应生成 ::after 下划线')
  assert.notEqual(activeUnderline.content, 'normal', '选中导航项 ::after 应设置 content')
  assert.equal(activeUnderline.height, '2px', '选中导航项下划线高度应为 2px')
  assert.equal(activeUnderline.backgroundColor, activeUnderline.accentColor, '选中导航项下划线颜色应为 accent 紫')
  for (const label of labels.filter(label => label !== '产品库')) {
    const inactiveUnderline = await readUnderline(nav.getByRole('link', { name: label, exact: true }))
    assert.equal(inactiveUnderline.content, 'none', `未选中导航项「${label}」不应有 ::after 下划线`)
  }
  const topbar = page.getByTestId('workspace-topbar')
  const productCanvas = nav.getByRole('link', { name: '产品画布', exact: true })
  assert.equal(await productCanvas.locator('svg').count(), 1)
  assert.equal(new URL(await productCanvas.getAttribute('href'), baseUrl).pathname, '/product-canvas')
  assert.equal(new URL(await productCanvas.getAttribute('href'), baseUrl).searchParams.get('floorId'), 'FLOOR-NAV')
  assert.equal(await page.getByTestId('workspace-topbar-context').count(), 0, '顶栏不显示项目/楼层上下文行')
  assert.equal(await topbar.getByRole('button', { name: /查看空间模板/ }).count(), 0, '顶栏不提供空间模板入口')
  assert.equal(await topbar.getByTestId('sidebar-expand-handle').count(), 0, '顶栏不提供项目导航展开按钮')
  assert.equal(await page.getByTestId('app-sidebar').getByRole('link', { name: '导入记录', exact: true }).count(), 0,
    '侧栏不再提供导入记录入口')
  const bookLink = nav.getByRole('link', { name: '提案册', exact: true })
  assert.equal(new URL(await bookLink.getAttribute('href'), baseUrl).pathname, '/proposal-book')
  assert.equal(new URL(await bookLink.getAttribute('href'), baseUrl).searchParams.get('floorId'), 'FLOOR-NAV')
  const listLink = nav.getByRole('link', { name: '全案清单', exact: true })
  assert.equal(new URL(await listLink.getAttribute('href'), baseUrl).pathname, '/proposal')
  assert.equal(new URL(await listLink.getAttribute('href'), baseUrl).searchParams.get('floorId'), 'FLOOR-NAV')

  const topbarUser = page.getByTestId('user-session')
  await topbarUser.getByText('测试用户', { exact: true }).waitFor()
  const listBox = await listLink.boundingBox()
  const userBox = await topbarUser.boundingBox()
  assert.ok(userBox.x >= listBox.x + listBox.width, '用户信息位于全案清单右侧')
  const topbarTrigger = page.getByTestId('workspace-center-trigger')
  await topbarTrigger.hover()
  const topbarPanel = page.getByTestId('workspace-center-panel')
  await topbarPanel.waitFor()
  await page.waitForTimeout(160)
  const panelBox = await topbarPanel.boundingBox()
  const triggerBox = await topbarTrigger.boundingBox()
  assert.ok(Math.abs(panelBox.y - (triggerBox.y + triggerBox.height + 8)) < 2, '顶栏用户菜单向触发器下方展开')
  assert.deepEqual(
    await topbarPanel.getByRole('link').evaluateAll(elements => elements.map(element => element.getAttribute('href'))),
    ['/favorites', '/workspace/quotes', '/workspace/personal-center', '/workspace/users'],
    '顶栏用户菜单与侧栏账号菜单使用相同入口',
  )
  assert.equal(await topbarPanel.getByRole('button', { name: '退出登录', exact: true }).count(), 1)
  await page.keyboard.press('Escape')
  await topbarPanel.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'workspace-center-trigger',
    'Esc 关闭后焦点返回顶栏用户入口')

  await bookLink.click()
  await page.waitForURL(url => url.pathname === '/proposal-book')
  await page.getByTestId('proposal-book-page').waitFor()
  await page.getByRole('heading', { name: '提案册', exact: true }).waitFor()
  await page.getByText('功能敬请期待', { exact: false }).waitFor()
  assert.equal(await bookLink.getAttribute('aria-current'), 'page', '提案册页应高亮提案册入口')

  const expectProductCanvas = async entry => {
    await entry.click()
    await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('floorId') === 'FLOOR-NAV'
      && url.searchParams.get('zoneId') === 'NAV-ROOM')
    await page.getByTestId('product-canvas-page').waitFor()
    const preview = page.getByTestId('white-model-preview')
    await preview.waitFor()
    await page.waitForFunction(() => document.querySelector('[data-testid="white-model-preview"]')?.dataset.ready === 'true', undefined, { timeout: 15000 })
    assert.equal(await preview.getAttribute('data-furniture'), '1', '产品画布应显示当前空间的真实家具')
    await page.getByRole('heading', { name: '3D 空间预览 · 导航测试房间', exact: true }).waitFor()
  }
  await expectProductCanvas(productCanvas)
  assert.equal(await productCanvas.getAttribute('aria-current'), 'page', '产品画布页应高亮产品画布入口')

  await page.goto(baseUrl + '/canvas?floorId=FLOOR-NAV', { waitUntil: 'networkidle' })
  await expectProductCanvas(page.getByTestId('enter-product-canvas'))
  await page.goto(baseUrl + '/canvas?floorId=FLOOR-NAV&mode=design&zoneId=NAV-ROOM&view=products', { waitUntil: 'networkidle' })
  await page.getByTestId('tab-product-selection').click()
  const selectStep = page.getByTestId('scheme-step-select')
  await selectStep.waitFor()
  if (await selectStep.getAttribute('aria-pressed') !== 'true') await selectStep.click()
  await expectProductCanvas(page.getByTestId('design-enter-product-canvas').getByTestId('enter-product-canvas'))

  assert.deepEqual(errors, [])
  await workspaceContext.close()

  // 数据录入员账号：顶部只保留产品库入口，登录/访问根路径默认落到产品库，本地商品管理仍从产品库进入。
  const entryContext = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  await mockApi(entryContext, 'DATA_ENTRY')
  const entryPage = await entryContext.newPage()
  const entryErrors = []
  entryPage.on('pageerror', error => entryErrors.push(error.message))
  await entryPage.goto(baseUrl + '/products', { waitUntil: 'networkidle' })
  const entryNav = entryPage.getByRole('navigation', { name: '主导航' })
  await entryPage.waitForFunction(() => document.querySelectorAll('nav[aria-label="主导航"] a').length === 1)
  const entryLabels = await entryNav.getByRole('link').evaluateAll(elements => elements.map(element => element.textContent.trim()))
  assert.deepEqual(entryLabels, ['产品库'], '数据录入员顶部导航只保留产品库')
  await entryPage.getByTestId('user-session').getByText('测试用户', { exact: true }).waitFor()
  await entryPage.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await entryPage.evaluate(() => {
    const user = document.querySelector('[data-testid="user-session"]').getBoundingClientRect()
    const nav = document.querySelector('nav[aria-label="主导航"]').getBoundingClientRect()
    return { userBottom: user.bottom, navTop: nav.top, horizontalOverflow: document.querySelector('[data-testid="workspace-topbar"]').scrollWidth > window.innerWidth }
  })
  assert.ok(mobileLayout.userBottom <= mobileLayout.navTop + 1, '窄屏用户信息与导航分行显示')
  assert.equal(mobileLayout.horizontalOverflow, false, '窄屏顶栏不横向溢出')
  assert.equal(await entryPage.getByTestId('workspace-topbar').getByText('商品录入', { exact: true }).count(), 0,
    '顶部导航不再提供独立的商品录入按钮')
  const entryProductsLink = entryNav.getByRole('link', { name: '产品库', exact: true })
  assert.equal(await entryPage.getByTestId('app-sidebar').getByRole('link', { name: '导入记录', exact: true }).count(), 0,
    '数据录入员侧栏也不提供导入记录入口')
  assert.equal(await entryProductsLink.locator('svg').count(), 1, '产品库入口应包含图标')
  const entryLayout = await entryProductsLink.evaluate(element => {
    const icon = element.querySelector('svg').getBoundingClientRect()
    const text = element.querySelector('span').getBoundingClientRect()
    return { iconBottom: icon.bottom, textTop: text.top }
  })
  assert.ok(entryLayout.iconBottom <= entryLayout.textTop + 1, '图标应在文字上方')
  assert.equal(await entryProductsLink.getAttribute('aria-current'), 'page')

  const manageLocalLink = entryPage.getByRole('link', { name: '管理本地商品', exact: true })
  await manageLocalLink.waitFor()
  assert.equal(await manageLocalLink.getAttribute('href'), '/products/local', '本地商品管理仍从产品库进入')
  await manageLocalLink.click()
  await entryPage.waitForURL(url => url.pathname === '/products/local')
  assert.equal(await entryProductsLink.getAttribute('aria-current'), 'page', '本地商品管理页仍高亮产品库入口')
  assert.equal(await entryPage.getByTestId('app-sidebar').count(), 0, '本地商品管理不显示项目工作树')

  await entryPage.goto(baseUrl + '/', { waitUntil: 'networkidle' })
  await entryPage.waitForURL(url => url.pathname === '/products')
  assert.deepEqual(entryErrors, [])

  console.log('Topbar navigation passed: 6 links, all 3 产品画布 entries with floor context, 提案册 placeholder, and the data-entry navigation.')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
