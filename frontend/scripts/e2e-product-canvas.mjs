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

const projectId = 'OPRJ-PC'
const floorOne = 'OFLR-PC-1'
const floorTwo = 'OFLR-PC-2'
const productDesk = { id: 'SKU-1', variantId: 'SKU-1', rspuId: 'RSPU-1', name: '胡桃木会议桌', variant: '1800×900', price: 2600, desc: '', kind: 'desk', uses: [], widthCm: 180, depthCm: 90, widthMm: 1800, depthMm: 900 }
const productSofa = { id: 'SKU-2', variantId: 'SKU-2', rspuId: 'RSPU-2', name: '布艺沙发', variant: '双人位', price: 1680, desc: '', kind: 'sofa', uses: [], widthCm: 160, depthCm: 90, widthMm: 1600, depthMm: 900 }

const floorPlans = {
  [floorOne]: { floorId: floorOne, projectId, name: '一层', sortOrder: 0, referenceImages: [] },
  [floorTwo]: { floorId: floorTwo, projectId, name: '二层', sortOrder: 1, referenceImages: [] },
}
const zoneA = {
  id: 'ROOM-A', kind: 'zone', x: 0, y: 0, w: 8000, h: 6000, name: '大会议室', zoneType: 'MEETING_ROOM',
  reviewUnit: 'mm', evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', confirmed: true,
  reviewConfirmation: { status: 'CONFIRMED', confirmSource: 'MANUAL' },
  polygon: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]],
}
const deskA = {
  id: 'DESK-A', kind: 'furniture', zoneId: 'ROOM-A', label: '会议桌A', furnitureTemplateId: 'desk-straight',
  x: 1200, y: 1200, w: 1800, h: 900, rotation: 0, layoutConfirmed: true,
  productId: productDesk.id, productSelection: { cartLineId: 'LINE-A', product: productDesk },
}
const chairA = {
  id: 'CHAIR-A', kind: 'furniture', zoneId: 'ROOM-A', label: '会议椅A', furnitureTemplateId: 'chair-meeting-observer',
  x: 3200, y: 1400, w: 500, h: 500, rotation: 0, layoutConfirmed: true, productId: '',
}
const zoneB = {
  ...zoneA, id: 'ROOM-B', x: 12000, y: 0, name: '开放办公区', zoneType: 'OPEN_OFFICE',
  polygon: [[12000, 0], [19000, 0], [19000, 5000], [12000, 5000]],
  reviewConfirmation: { status: 'STALE', confirmSource: 'SYSTEM_AUTO' },
}
const deskB = {
  ...deskA, id: 'DESK-B', zoneId: 'ROOM-B', label: '开放区工位', x: 13000, y: 1000,
  productId: '', productSelection: undefined,
}
const zoneC = {
  ...zoneA, id: 'ROOM-C', x: 22000, y: 0, name: '待排版房间', zoneType: 'OFFICE',
  polygon: [[22000, 0], [28000, 0], [28000, 5000], [22000, 5000]],
}
const deskC = { ...deskB, id: 'DESK-C', zoneId: 'ROOM-C', label: '待排版工位', x: 23000, y: 1000, layoutConfirmed: false }
const zoneD = {
  ...zoneA, id: 'ROOM-D', x: 0, y: 0, w: 6000, h: 4000, name: '二层洽谈室', zoneType: 'RECEPTION',
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
}
const sofaD = {
  id: 'SOFA-D', kind: 'furniture', zoneId: 'ROOM-D', label: '洽谈沙发', furnitureTemplateId: 'sofa-double',
  x: 900, y: 900, w: 1600, h: 900, rotation: 0, layoutConfirmed: true,
  productId: productSofa.id, productSelection: { cartLineId: 'LINE-D', product: productSofa },
}

const canvases = new Map([
  [floorOne, { projectId: floorOne, revision: 5, schemeToken: 'TOKEN-1', mode: 'overview', designZoneId: null, files: [], blank: false, objects: [zoneA, deskA, chairA, zoneB, deskB, zoneC, deskC] }],
  [floorTwo, { projectId: floorTwo, revision: 2, schemeToken: 'TOKEN-2', mode: 'overview', designZoneId: null, files: [], blank: false, objects: [zoneD, sofaD] }],
])
const schemes = new Map([
  [`${floorOne}:ROOM-A`, { activeSlot: 'B', alternativeSaved: true, confirmedSlot: 'B', slots: ['A', 'B'] }],
  [`${floorOne}:ROOM-B`, { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null, slots: ['A'] }],
  [`${floorOne}:ROOM-C`, { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null, slots: ['A'] }],
  [`${floorTwo}:ROOM-D`, { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null, slots: ['A'] }],
])
const schemeFor = (floorId, zoneId) => schemes.get(`${floorId}:${zoneId}`) || { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null, slots: ['A'] }
const MESSAGES = {
  UNSAVED: '画布尚未保存，请先保存当前编辑后再进入产品画布',
  REVIEW_PENDING: '当前空间待复核确认，请先完成空间复核',
  LAYOUT_PENDING: '当前空间待确认排版，请先完成排版并确认家具',
}

function contextFor(floorId, zoneId, clientRevision, readOnly) {
  const canvas = canvases.get(floorId)
  const objects = canvas?.objects || []
  const zone = objects.find(item => item.kind === 'zone' && item.id === zoneId)
  if (!zone) return null
  const furniture = objects.filter(item => item.kind === 'furniture' && item.zoneId === zoneId)
  const reviewConfirmed = zone.reviewConfirmation?.status === 'CONFIRMED'
  const layoutConfirmed = furniture.length > 0 && furniture.every(item => item.layoutConfirmed)
  const state = schemeFor(floorId, zoneId)
  let blocker = null
  if (clientRevision !== null && canvas && clientRevision > canvas.revision) blocker = { code: 'UNSAVED', message: MESSAGES.UNSAVED }
  else if (!reviewConfirmed) blocker = { code: 'REVIEW_PENDING', message: MESSAGES.REVIEW_PENDING }
  else if (!layoutConfirmed) blocker = { code: 'LAYOUT_PENDING', message: MESSAGES.LAYOUT_PENDING }
  return {
    projectId, projectName: '产品画布测试项目', floorId, floorName: floorPlans[floorId]?.name || '',
    zoneId, zoneName: zone.name, revision: canvas?.revision ?? null, schemeToken: canvas?.schemeToken ?? null,
    scheme: { activeSlot: state.activeSlot, confirmedSlot: state.confirmedSlot, confirmed: !!state.confirmedSlot, slots: state.slots },
    readOnly: !!readOnly, reviewConfirmed, layoutConfirmed, blocker, canFormalSelect: !blocker && !readOnly,
    furniture: furniture.map(item => ({
      id: item.id, label: item.label || '未命名家具', x: item.x, y: item.y, w: item.w, h: item.h, rotation: item.rotation || 0,
      layoutConfirmed: !!item.layoutConfirmed, productId: item.productId || null,
      productName: item.productSelection?.product?.name || null, variantName: item.productSelection?.product?.variant || null,
      price: item.productSelection?.product?.price ?? null, imageUrl: item.productSelection?.product?.imageUrl ?? null,
    })),
  }
}

async function mockApi(context, options = {}) {
  const { readOnly = false, role = 'DEALER' } = options
  const user = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId, name: '产品画布测试项目', customerRequirements: '', requirementsRevision: 0, status: 'DESIGNING',
      leader: { userId: user.userId, username: user.username, displayName: user.displayName, role: 'LEADER',
        permissions: readOnly ? ['READ'] : ['READ', 'EDIT', 'EXPORT_PROJECT'] },
      collaborators: [], referenceImages: [], floors: [floorPlans[floorOne], floorPlans[floorTwo]],
    }])
    if (path === '/api/v1/office/projects/budgets') return ok({})
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) return ok({ projectId, floors: [] })
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments`) return ok({ attachments: [], customerRequirements: '', requirementsRevision: 0 })
    const canvasMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas$/)
    if (canvasMatch) {
      const floorId = canvasMatch[1]
      if (method === 'PUT') {
        const draft = request.postDataJSON()
        canvases.set(floorId, { ...draft, projectId: floorId })
      }
      return ok(canvases.get(floorId) || null)
    }
    const productCanvasMatch = path.match(/^\/api\/v1\/office\/floors\/([^/]+)\/product-canvas$/)
    if (productCanvasMatch) {
      const floorId = productCanvasMatch[1]
      const zoneId = url.searchParams.get('zoneId') || ''
      if (options.roomBReady && zoneId === 'ROOM-B') await options.roomBReady
      const revision = url.searchParams.get('revision')
      const contextData = contextFor(floorId, zoneId, revision === null ? null : Number(revision), readOnly)
      if (!contextData) return route.fulfill({ json: { code: 400, message: '当前楼层不存在该空间', data: null } })
      return ok(contextData)
    }
    const schemeMatch = path.match(/^\/api\/v1\/office\/floors\/([^/]+)\/room-scheme/)
    if (schemeMatch && path.endsWith('/room-scheme')) {
      const floorId = schemeMatch[1]
      const state = schemeFor(floorId, url.searchParams.get('zoneId') || '')
      return ok({ activeSlot: state.activeSlot, alternativeSaved: state.alternativeSaved, confirmedSlot: state.confirmedSlot, slots: state.slots })
    }
    if (schemeMatch && path.endsWith('/room-scheme/slots')) return ok({ activeSlot: 'A', active: [], inactive: [] })
    if (path.endsWith('/proposal-confirmation')) return ok(null)
    if (path.endsWith('/product-bundles')) return ok([])
    if (path.endsWith('/cart')) return ok([])
    if (path === '/api/v1/office/products') return ok([])
    if (path === '/api/v1/office/local-products') return ok({ canWrite: true, products: [], hasMore: false, onCount: 0, offCount: 0 })
    if (path === '/api/v1/products/capabilities') return ok({ managed: true })
    if (path === '/api/v1/products/page') return ok({ rows: [], total: 0, catalogTotal: 0, activeTotal: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse') return ok({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: false })
    if (path === '/api/v1/products/browse/facets') return ok({ categories: [], colors: [], tags: [], suppliers: [], priceBands: [] })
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

  const workspaceContext = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  let releaseRoomB
  let roomBReady = new Promise(resolve => { releaseRoomB = resolve })
  await mockApi(workspaceContext, { roomBReady })
  const page = await workspaceContext.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  // 刷新直达：项目、楼层、房间、有效方案与真实方案内容全部带入。
  await page.goto(`${baseUrl}/product-canvas?floorId=${floorOne}&zoneId=ROOM-A`, { waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-content').waitFor()
  assert.ok((await page.getByTestId('product-canvas-project').innerText()).includes('产品画布测试项目'), '应展示所属项目')
  assert.equal(await page.getByTestId('product-canvas-floor-select').inputValue(), floorOne)
  assert.equal(await page.getByTestId('product-canvas-room-select').inputValue(), 'ROOM-A')
  const schemeText = await page.getByTestId('product-canvas-scheme').innerText()
  assert.ok(schemeText.includes('Plan B') && schemeText.includes('已确认'), '应展示当前有效方案及确认状态')
  assert.equal(await page.getByTestId('product-canvas-item').count(), 2, '应展示房间真实家具')
  const firstItem = await page.getByTestId('product-canvas-item').first().innerText()
  assert.ok(firstItem.includes('会议桌A') && firstItem.includes('胡桃木会议桌') && firstItem.includes('1800×900'), '应展示家具与已选商品')
  const summaryText = await page.getByTestId('product-canvas-summary').innerText()
  assert.ok(summaryText.includes('已选品 1 件') && summaryText.includes('待选品 1 件'), '汇总应区分已选品与待选品')
  await page.locator('[data-testid="product-canvas-plan"] svg').first().waitFor()
  await page.waitForFunction(() => {
    const query = new URL(location.href).searchParams
    return query.get('projectId') === 'OPRJ-PC' && query.get('floorId') === 'OFLR-PC-1'
      && query.get('zoneId') === 'ROOM-A' && query.get('slot') === 'B'
  })

  // 切换房间：待复核与待确认排版给出明确阻断提示。
  await page.getByTestId('product-canvas-room-select').selectOption('ROOM-B')
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'ROOM-B')
  await page.getByTestId('product-canvas-loading').waitFor()
  assert.equal(await page.getByTestId('product-canvas-summary').count(), 0, '慢请求期间不展示上一房间的清单')
  assert.equal(await page.getByTestId('product-canvas-scheme').count(), 0, '慢请求期间不展示上一房间的方案')
  releaseRoomB()
  const reviewBlocker = page.getByTestId('product-canvas-blocker')
  await reviewBlocker.waitFor()
  assert.equal(await reviewBlocker.getAttribute('data-blocker-code'), 'REVIEW_PENDING')
  assert.equal((await page.getByTestId('product-canvas-blocker-message').innerText()).trim(), MESSAGES.REVIEW_PENDING)

  await page.getByTestId('product-canvas-room-select').selectOption('ROOM-C')
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'ROOM-C')
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-blocker"]')?.getAttribute('data-blocker-code') === 'LAYOUT_PENDING')
  assert.equal((await page.getByTestId('product-canvas-blocker-message').innerText()).trim(), MESSAGES.LAYOUT_PENDING)

  // 切换楼层：上下文切到另一层可用房间，刷新直达仍然正确。
  await page.getByTestId('product-canvas-floor-select').selectOption(floorTwo)
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('floorId') === floorTwo)
  await page.getByTestId('product-canvas-content').waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-room-select"]')?.value === 'ROOM-D')
  assert.equal(await page.getByTestId('product-canvas-floor-select').inputValue(), floorTwo)
  assert.ok((await page.getByTestId('product-canvas-scheme').innerText()).includes('Plan A') && (await page.getByTestId('product-canvas-scheme').innerText()).includes('未确认'))
  const floorTwoItem = await page.getByTestId('product-canvas-item').first().innerText()
  assert.ok(floorTwoItem.includes('洽谈沙发') && floorTwoItem.includes('布艺沙发'), '切换楼层后应展示该层房间内容')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-content').waitFor()
  assert.equal(await page.getByTestId('product-canvas-floor-select').inputValue(), floorTwo)
  await page.waitForFunction(() => document.querySelector('[data-testid="product-canvas-room-select"]')?.value === 'ROOM-D')
  assert.ok((await page.getByTestId('product-canvas-item').first().innerText()).includes('洽谈沙发'), '刷新直达应恢复同一楼层与房间上下文')

  // 返回：回到对应空间的选品画布。
  await page.getByTestId('product-canvas-back').click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('floorId') === floorTwo
    && url.searchParams.get('zoneId') === 'ROOM-D' && url.searchParams.get('mode') === 'design'
    && url.searchParams.get('view') === 'products')

  // 整层入口：可用房间携带完整上下文进入，待复核/待排版原因与页面一致。
  await page.goto(`${baseUrl}/canvas?floorId=${floorOne}&zoneId=ROOM-A`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="enter-product-canvas"][data-zone-id="ROOM-A"]').waitFor()
  await page.getByTestId('enter-product-canvas').click({ force: true })
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('projectId') === projectId
    && url.searchParams.get('floorId') === floorOne && url.searchParams.get('zoneId') === 'ROOM-A')
  await page.getByTestId('product-canvas-content').waitFor()

  await page.goto(`${baseUrl}/canvas?floorId=${floorOne}&zoneId=ROOM-B`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="enter-product-canvas"][data-zone-id="ROOM-B"]').waitFor()
  await page.getByTestId('enter-product-canvas').click({ force: true })
  await page.locator('[data-scope="space-review"]').getByText(MESSAGES.REVIEW_PENDING, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/canvas', '待复核空间不得进入产品画布')

  await page.goto(`${baseUrl}/canvas?floorId=${floorOne}&zoneId=ROOM-C`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="enter-product-canvas"][data-zone-id="ROOM-C"]').waitFor()
  await page.getByTestId('enter-product-canvas').click({ force: true })
  await page.locator('[data-scope="space-review"]').getByText(MESSAGES.LAYOUT_PENDING, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/canvas', '待确认排版空间不得进入产品画布')

  // 选品步骤入口：同样带入楼层、房间上下文。
  await page.goto(`${baseUrl}/canvas?floorId=${floorOne}&mode=design&zoneId=ROOM-A&view=products`, { waitUntil: 'networkidle' })
  await page.getByTestId('tab-product-selection').click()
  const selectStep = page.getByTestId('scheme-step-select')
  await selectStep.waitFor()
  if (await selectStep.getAttribute('aria-pressed') !== 'true') await selectStep.click()
  await page.getByTestId('design-enter-product-canvas').getByTestId('enter-product-canvas').click({ force: true })
  await page.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('floorId') === floorOne
    && url.searchParams.get('zoneId') === 'ROOM-A')
  await page.getByTestId('product-canvas-content').waitFor()

  // 未保存：整层入口与页面提示同一原因。
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await page.evaluate(({ key, objects }) => {
    localStorage.setItem(key, JSON.stringify({
      objects, files: [], blank: false, canvasRevision: 6, savedCanvasRevision: 5,
      canvasMode: 'overview', designZoneId: null, schemeToken: 'TOKEN-1', cart: [],
    }))
  }, { key: 'rsdp-office-v01:MOCK-USER:OFLR-PC-1', objects: canvases.get(floorOne).objects })
  await page.goto(`${baseUrl}/canvas?floorId=${floorOne}&zoneId=ROOM-A`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="enter-product-canvas"][data-zone-id="ROOM-A"]').waitFor()
  await page.getByTestId('enter-product-canvas').click({ force: true })
  await page.locator('[data-scope="space-review"]').getByText(MESSAGES.UNSAVED, { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/canvas', '未保存画布不得进入产品画布')
  await page.goto(`${baseUrl}/product-canvas?floorId=${floorOne}&zoneId=ROOM-A`, { waitUntil: 'networkidle' })
  await page.getByTestId('product-canvas-blocker').waitFor()
  assert.equal(await page.getByTestId('product-canvas-blocker').getAttribute('data-blocker-code'), 'UNSAVED')
  assert.equal((await page.getByTestId('product-canvas-blocker-message').innerText()).trim(), MESSAGES.UNSAVED)
  assert.deepEqual(errors, [])
  await workspaceContext.close()

  // 只读账号：可查看产品画布内容，但正式选品禁用并展示一致提示。
  const readOnlyContext = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  await mockApi(readOnlyContext, { readOnly: true, role: 'USER' })
  const readOnlyPage = await readOnlyContext.newPage()
  const readOnlyErrors = []
  readOnlyPage.on('pageerror', error => readOnlyErrors.push(error.message))
  await readOnlyPage.goto(`${baseUrl}/canvas?floorId=${floorOne}&zoneId=ROOM-A`, { waitUntil: 'networkidle' })
  await readOnlyPage.locator('[data-testid="enter-product-canvas"][data-zone-id="ROOM-A"]').waitFor()
  await readOnlyPage.getByTestId('enter-product-canvas').click({ force: true })
  await readOnlyPage.waitForURL(url => url.pathname === '/product-canvas' && url.searchParams.get('zoneId') === 'ROOM-A')
  await readOnlyPage.getByTestId('product-canvas-content').waitFor()
  const readOnlyBanner = readOnlyPage.getByTestId('product-canvas-readonly')
  await readOnlyBanner.waitFor()
  assert.ok((await readOnlyBanner.innerText()).includes('只读查看模式'), '只读账号应看到只读提示')
  assert.equal(await readOnlyPage.getByTestId('product-canvas-formal-select').count(), 0, '产品画布不提供额外正式选品按钮')
  assert.equal((await readOnlyPage.getByTestId('product-canvas-item').first().innerText()).includes('胡桃木会议桌'), true, '只读账号仍可查看方案内容')
  assert.deepEqual(readOnlyErrors, [])
  await readOnlyContext.close()

  console.log('Product canvas context, switching, return, blockers, unsaved and read-only tests passed')
} finally {
  await browser?.close()
  app?.kill('SIGTERM')
}
