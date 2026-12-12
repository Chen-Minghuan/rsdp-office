import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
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
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))

  const projectId = 'PROJECT-RACE'
  const floorOne = 'FLOOR-RACE-1'
  const floorTwo = 'FLOOR-RACE-2'
  const variantId = 'WG-1938-V001'
  const zoneOne = {
    id: 'Z1', kind: 'zone', x: 0, y: 0, w: 5000, h: 4000, name: '一层空间', zoneType: 'RECEPTION', seats: 0, note: '',
    tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]],
  }
  const zoneTwo = {
    id: 'Z2', kind: 'zone', x: 0, y: 0, w: 6000, h: 5000, name: '二层空间', zoneType: 'OPEN_OFFICE', seats: 0, note: '',
    tone: 'green', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0, 0], [6000, 0], [6000, 5000], [0, 5000]],
  }
  const chair = {
    id: 'C1', kind: 'furniture', zoneId: 'Z1', furnitureTemplateId: 'chair-office', label: '四脚访客椅',
    moduleSnapshot: { id: 'chair-module', name: '四脚访客椅', category: '椅类', kind: 'chair', widthMm: 510, depthMm: 540, heightMm: 780, glyphTemplateId: 'chair-office', custom: true },
    x: 500, y: 500, w: 510, h: 540, rotation: 0, productId: '', layoutConfirmed: true,
  }
  const desk = {
    id: 'D1', kind: 'furniture', zoneId: 'Z2', furnitureTemplateId: 'desk-straight', label: '二层办公桌',
    x: 700, y: 700, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: true,
  }
  const product = {
    id: variantId, rspuId: 'WG-1938', variantId, name: 'WG-1938 四脚访客椅', widthMm: 510, depthMm: 540, heightMm: 780,
    widthCm: 51, depthCm: 54, price: 1075, desc: '', variant: '胡桃木色', kind: 'chair', uses: ['RECEPTION'],
  }
  const candidate = { product, tier: 'CLOSE', fitRatio: 0.98, relevanceScore: 98, rotationDeg: 0, remainingWidthMm: 0, remainingDepthMm: 0, matchReason: '同品类四脚结构' }
  const imported = {
    rspuId: 'WG-1938', rspuCode: 'WG-1938', externalCode: 'WG-1938', productName: product.name,
    categoryPath: ['椅类'], colorPrimaryName: '胡桃木色', primaryImageUrl: null, retailPrice: 1075,
    status: 'active', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  }
  const detail = {
    ...imported, description: '测试商品', sourceChannel: 'SHARED', ownerFactoryCode: null, sourceFactoryName: null, deletedAt: null, images: [],
    variants: [{
      variantId, displayName: '胡桃木色', sizeCode: '510×540×780', sizeText: '510×540×780', dimensions: '510×540×780',
      dimensionsText: '510×540×780', widthMm: 510, packageCount: 1, packageVolumeCbm: null, grossWeight: null,
      colorCode: 'WALNUT', colorText: '胡桃木色', materialCode: 'WOOD', materialText: '实木', retailPrice: 1075,
      status: 'active', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    }],
  }
  const canvases = {
    [floorOne]: { projectId: floorOne, revision: 3, mode: 'design', designZoneId: 'Z1', objects: [zoneOne, chair], files: [], blank: false, schemeToken: null },
    [floorTwo]: { projectId: floorTwo, revision: 9, mode: 'design', designZoneId: 'Z2', objects: [zoneTwo, desk], files: [], blank: false, schemeToken: null },
  }
  const saves = []
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && method === 'GET') return respond([{
      projectId, name: '楼层竞态测试项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [], referenceImages: [],
      floors: [
        { projectId, floorId: floorOne, name: '一层', sortOrder: 1 },
        { projectId, floorId: floorTwo, name: '二层', sortOrder: 2 },
      ],
    }])
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true, dealer: false, effectiveVisible: true })
    if (path === '/api/v1/office/products' || path.endsWith('/cart')) return respond([])
    if (path === `/api/v1/office/projects/${floorOne}/canvas` || path === `/api/v1/office/projects/${floorTwo}/canvas`) {
      const floorId = path.includes(floorOne) ? floorOne : floorTwo
      if (method === 'PUT') {
        const body = request.postDataJSON()
        saves.push({ floorId, objects: body.objects })
        canvases[floorId] = { ...canvases[floorId], ...body, objects: body.objects }
      }
      return respond(canvases[floorId])
    }
    if (path === '/api/v1/products/WG-1938') return respond(detail)
    if (path === `/api/v1/office/projects/${floorOne}/module-recommendations`) {
      const body = request.postDataJSON()
      return respond({ zoneId: body.zoneId, moduleId: body.moduleId, canvasRevision: body.canvasRevision, widthMm: 510, depthMm: 540, targetCategory: '椅类', sameModuleCount: 1, missingDimensions: 0, eligibleVariantCount: 1, candidates: [candidate] })
    }
    if (path === `/api/v1/office/projects/${floorOne}/module-products`) {
      const body = request.postDataJSON()
      // 延迟响应，留出切楼层的窗口。
      await new Promise(resolve => setTimeout(resolve, 1200))
      for (const item of canvases[floorOne].objects) {
        if (!body.targetIds.includes(item.id)) continue
        item.productId = body.productId
        item.productSelection = { ...candidate, cartLineId: `module-${item.id}`, sourceCanvasRevision: canvases[floorOne].revision }
      }
      const cartItems = body.targetIds.map(id => ({ lineId: `module-${id}`, projectId: floorOne, zoneId: body.zoneId, zoneName: '一层空间', productId: body.productId, qty: 1 }))
      canvases[floorOne].revision++
      return respond({ canvas: canvases[floorOne], cartItems, match: candidate })
    }
    return respond([])
  })

  await page.goto(`${baseUrl}/products/WG-1938?selectFor=1&floorId=${floorOne}&zoneId=Z1&targetIds=C1`, { waitUntil: 'networkidle' })
  const chooseButton = page.getByTestId('catalog-select-product')
  await chooseButton.waitFor()
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="catalog-select-product"]')
    return button instanceof HTMLButtonElement && !button.disabled
  })
  const moduleRequest = page.waitForRequest(req => new URL(req.url()).pathname.endsWith('/module-products'))
  await chooseButton.click()
  await moduleRequest

  // 响应还在一层接口上等待时切到二层，模拟迟到响应。
  await page.evaluate(async (floorId) => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const workspace = pinia._s.get('workspace')
    const office = pinia._s.get('office')
    workspace.selectFloorContext(floorId)
    await office.activateFloor(floorId)
  }, floorTwo)

  await page.getByText('楼层或方案已变化', { exact: false }).waitFor()
  const floorTwoObjects = await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return office.objects.map(object => object.id)
  })
  assert.ok(floorTwoObjects.includes('D1'), '二层应保持自己的办公桌')
  assert.ok(!floorTwoObjects.includes('C1'), '一层迟到响应不得写进二层 store')

  const floorTwoCache = await page.evaluate(floorId => {
    const state = JSON.parse(localStorage.getItem(`rsdp-office-v01:MOCK-USER:${floorId}`) || 'null')
    return state?.objects?.map(object => object.id) || []
  }, floorTwo)
  assert.ok(!floorTwoCache.includes('C1'), '一层迟到响应不得写进二层本地缓存')

  // 再切回一层，触发二层保存；保存内容不能包含一层对象。
  await page.evaluate(async (floorId) => {
    const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
    const workspace = pinia._s.get('workspace')
    const office = pinia._s.get('office')
    workspace.selectFloorContext(floorId)
    await office.activateFloor(floorId)
  }, floorOne)
  const floorTwoSaves = saves.filter(save => save.floorId === floorTwo)
  assert.ok(floorTwoSaves.length > 0, '切层时应向二层保存接口发出请求')
  const lastFloorTwoSave = floorTwoSaves.at(-1)
  const savedIds = lastFloorTwoSave.objects.map(object => object.id)
  assert.ok(savedIds.includes('D1'), '二层保存应包含二层办公桌')
  assert.ok(!savedIds.includes('C1'), '二层保存接口不得收到一层对象')

  assert.equal(canvases[floorOne].objects.find(object => object.id === 'C1').productId, variantId, '服务端一层仍应完成选品')
  assert.deepEqual(pageErrors, [], `页面不应有运行错误：${pageErrors.join('; ')}`)
  console.log('楼层竞态通过：迟到选品响应不写二层 store/缓存，二层保存请求不含一层对象。全部 API 模拟。')
} finally {
  await browser?.close()
  if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
}
