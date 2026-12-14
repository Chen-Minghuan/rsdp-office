import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1' }, stdio: 'ignore' })
const outDir = process.env.OUT_DIR || '/tmp/rsdp-module-recommendations'
let browser, page
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先构建，预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await mkdir(outDir, { recursive: true })
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1800, height: 1150 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  page = await context.newPage()
  const errors = []
  const runtimeErrors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') runtimeErrors.push(message.text()) })
  let saved = null, empty = false, fail = false, unavailable = false, delayA = false, noCatalog = false, allMissingDimensions = false, stall = false
  let canvasSaves = 0
  let waitForSelection, waitForStyleRanking
  const selections = [], queries = []
  const styleQueries = []
  const baseByModule = new Map()
  const floorPhoto = '/uploads/images/style-reference.png'
  const previewImage = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#f7f4f0"/><rect x="170" y="210" width="460" height="170" rx="20" fill="#a67c52"/><rect x="210" y="380" width="35" height="100" fill="#6e5138"/><rect x="555" y="380" width="35" height="100" fill="#6e5138"/></svg>')
  const localSku = 'OFFICE-LOCAL-MEDIUM'
  const products = [
    ['EXACT', '精确尺寸办公桌', 1200, 600, 1000, '暮山黑橡+深灰银钢脚+灯带'],
    [localSku, '宽松办公桌', 1000, 500, 0, '蜜芽胡桃+雅士白'],
    ['SMALL', '小尺寸边桌', 600, 300, 400, '月影胡桃+海鸥灰'],
    ['ROTATED', '旋转适配长桌', 550, 1150, 900, '雾山核桃+液态银'],
    ['QUOTE', '待报价办公桌', 1100, 500, 0, '雅士白+爱马仕橙'],
  ].map(([id, name, widthMm, depthMm, price, colorPrimaryName]) => ({ id, rspuId: 'MASTER-' + id, variantId: id, name, colorPrimaryName, widthMm, depthMm, price, widthCm: widthMm / 10, depthCm: depthMm / 10, desc: '', variant: '真实规格 API 模拟', kind: 'other', uses: ['OTHER'] }))
  products.forEach(product => { product.imageUrl = previewImage })
  const localProduct = products.find(product => product.id === localSku)
  localProduct.rspuId = 'OFFICE-LOCAL-LOCAL-MASTER'
  localProduct.variantId = 'MEDIUM'
  products.push(...Array.from({ length: 30 }, (_, index) => ({
    id: `FILL-${index}`, rspuId: `MASTER-FILL-${index}`, variantId: `FILL-${index}`, name: `滚动候选 ${index + 1}`,
    widthMm: 1190, depthMm: 590, price: 100 + index, widthCm: 119, depthCm: 59, desc: '', variant: '滚动回归模拟', kind: 'other', uses: ['OTHER'],
  })))
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    const respond = (data, status = 200, message = '成功') => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message, data }) })
    if (path === '/api/v1/office/projects' && route.request().method() === 'GET') return respond([{
      projectId: 'OFFICE-PROJECT-001', name: '推荐测试项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1,
        referenceImages: [{ url: floorPhoto, name: '楼层桌款.png' }] }],
    }])
    if (path.endsWith('/canvas')) {
      if (route.request().method() === 'PUT') { canvasSaves++; saved = route.request().postDataJSON(); return respond(saved) }
      return respond(saved)
    }
    if (path.endsWith('/floors/OFFICE-PROJECT-001/reference-image')) {
      assert.equal(new URL(route.request().url()).searchParams.get('url'), floorPhoto)
      return route.fulfill({ contentType: 'image/png', body: 'fixture image' })
    }
    if (path.endsWith('/module-recommendations/style')) {
      const body = route.request().postData()
      const input = JSON.parse(body.split('\r\n').find(line => line.startsWith('{"layout"')))
      const base = baseByModule.get(input.layout.moduleId)
      assert.ok(base)
      assert.equal(input.layout.canvasRevision, saved.revision)
      assert.match(body, /name="image"; filename="楼层桌款.png"/)
      styleQueries.push(input)
      const sorted = [...base.candidates]
      sorted.sort((a, b) => Number(b.product.id === localSku) - Number(a.product.id === localSku))
      if (waitForStyleRanking) await waitForStyleRanking
      return respond({ ...base, candidates: sorted, styleRanking: { applied: true, textRanked: true, imageRanked: true } })
    }
    if (path.endsWith('/cart') && route.request().method() === 'POST') {
      return respond(route.request().postDataJSON())
    }
    if (path.endsWith('/module-recommendations') || path.endsWith('/module-products')) {
      const body = route.request().postDataJSON()
      const current = saved.objects.find(item => item.id === body.moduleId)
      assert.equal(body.canvasRevision, saved.revision)
      assert.ok(current)
      const candidates = products.flatMap(product => {
        const options = [[product.widthMm, product.depthMm, 0], ...(body.allowRotation ? [[product.depthMm, product.widthMm, 90]] : [])]
          .filter(([w, d]) => w <= current.w && d <= current.h)
        if (!options.length) return []
        options.sort((a, b) => Math.min(b[0] / current.w, b[1] / current.h) - Math.min(a[0] / current.w, a[1] / current.h))
        const [w, d, rotationDeg] = options[0], fitRatio = Math.min(w / current.w, d / current.h)
        const tagOnly = product.id === 'ROTATED'
        return [{ product, rotationDeg, fitRatio, relevanceScore: (tagOnly ? 32 : 80) + fitRatio * 15,
          matchReason: tagOnly ? '六维标签相关 · 桌类' : '同品类 · 商品名称或规格名',
          remainingWidthMm: current.w - w, remainingDepthMm: current.h - d, tier: fitRatio >= .85 ? 'CLOSE' : fitRatio >= .6 ? 'RELAXED' : 'SMALL' }]
      }).sort((a, b) => b.relevanceScore - a.relevanceScore)
      if (path.endsWith('/module-products')) {
        selections.push(body)
        if (waitForSelection) await waitForSelection
        if (unavailable) return respond(null, 400, '商品已下架，请重新选择')
        const match = candidates.find(item => item.product.id === body.productId)
        assert.ok(match)
        const sameModules = saved.objects.filter(item => item.kind === 'furniture' && item.zoneId === body.zoneId
          && item.w === current.w && item.h === current.h
          && item.furnitureTemplateId === current.furnitureTemplateId
          && (item.heightMm ?? null) === (current.heightMm ?? null))
        const targets = body.applyToSameModules ? sameModules : [current]
        const cartItems = targets.map(item => {
          const lineId = 'module-' + item.id
          item.productId = body.productId
          item.productSelection = { ...match, cartLineId: lineId, sourceCanvasRevision: saved.revision }
          return { lineId, projectId: 'OFFICE-PROJECT-001', zoneId: body.zoneId, zoneName: '推荐测试空间', productId: body.productId, qty: 1 }
        })
        saved.revision++
        return respond({ canvas: saved, cartItems, match })
      }
      queries.push(body)
      if (stall) return // Leave pending to verify the actual browser request timeout.
      const sameModuleCount = saved.objects.filter(item => item.kind === 'furniture' && item.zoneId === body.zoneId
        && item.w === current.w && item.h === current.h
        && item.furnitureTemplateId === current.furnitureTemplateId
        && (item.heightMm ?? null) === (current.heightMm ?? null)).length
      const response = { zoneId: body.zoneId, moduleId: body.moduleId, canvasRevision: body.canvasRevision, widthMm: current.w, depthMm: current.h, targetCategory: '办公桌', sameModuleCount, missingDimensions: noCatalog ? 0 : allMissingDimensions ? 3 : 1, eligibleVariantCount: noCatalog ? 0 : allMissingDimensions ? 3 : products.length + 1, candidates: empty || noCatalog || allMissingDimensions ? [] : candidates }
      baseByModule.set(body.moduleId, response)
      if (delayA && body.moduleId === 'A' && !body.allowRotation) await new Promise(resolve => setTimeout(resolve, 900))
      if (fail) return respond(null, 503, '推荐服务暂不可用')
      return respond(response)
    }
    return respond(path.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  await page.goto(baseUrl + '/canvas?floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  saved = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001') || '{}')
    state.objects = [
      { id: 'Z', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '推荐测试空间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon: [[0,0],[6000,0],[6000,4000],[0,4000]] },
      ...['A', 'B'].map((id, index) => ({ id, kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-straight', label: '共享职员桌', x: 500 + index * 2000, y: 500, w: 1200, h: 600, rotation: 0, productId: '', layoutConfirmed: true })),
      { id: 'C', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-straight', label: '小桌 C', x: 500, y: 2300, w: 700, h: 400, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'OTHER', kind: 'furniture', zoneId: 'OTHER', furnitureTemplateId: 'chair-office', x: 10000, y: 0, w: 650, h: 650, rotation: 0, productId: 'KEEP', layoutConfirmed: true },
    ]
    state.canvasRevision = 9; state.canvasMode = 'design'; state.designZoneId = 'Z'; state.cart = []; state.floorPlan = null; state.spaceTemplate = null
    localStorage.setItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001', JSON.stringify(state))
    return { projectId: 'OFFICE-PROJECT-001', objects: state.objects, files: state.files || [],
      revision: state.canvasRevision, schemeToken: state.schemeToken ?? null,
      mode: state.canvasMode, designZoneId: state.designZoneId, blank: state.blank || false }
  })
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=Z&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  const designCanvas = page.getByTestId('office-design-canvas')
  const canvasStatus = page.getByTestId('canvas-operation-status')
  const selectTool = page.getByRole('button', { name: '选择', exact: true })
  const panTool = page.getByRole('button', { name: '拖动', exact: true })
  const selectionHelp = page.locator('#canvas-selection-help')
  const spaceLength = designCanvas.getByText('外接长 6,000 mm', { exact: true })
  const spaceWidth = designCanvas.getByText('外接宽 4,000 mm', { exact: true })
  const toggleDimensions = page.getByRole('button', { name: '尺寸标注', exact: true })
  await spaceLength.waitFor()
  await spaceWidth.waitFor()
  assert.equal((await canvasStatus.textContent()).trim(), '', '空闲时没有常驻操作说明')
  assert.equal(await canvasStatus.evaluate(element => element.getBoundingClientRect().height), 0, '空闲时状态区不占画布高度')
  assert.equal(await page.getByRole('button', { name: '选择操作说明', exact: true }).count(), 0)
  await selectionHelp.waitFor({ state: 'hidden' })
  await panTool.click()
  const beforeHelp = await designCanvas.boundingBox()
  await selectTool.hover()
  await selectionHelp.waitFor()
  assert.deepEqual(await designCanvas.boundingBox(), beforeHelp, '悬停提示不改变画布位置或尺寸')
  assert.equal(await designCanvas.evaluate(element => getComputedStyle(element).cursor), 'grab', '悬停不切换工具')
  await selectTool.click()
  assert.equal(await designCanvas.evaluate(element => getComputedStyle(element).cursor), 'crosshair', '点击仍切换到选择工具')
  await toggleDimensions.hover()
  await selectionHelp.waitFor({ state: 'hidden' })
  await panTool.press('Shift+Tab')
  await selectionHelp.waitFor()
  await selectTool.press('Escape')
  await selectionHelp.waitFor({ state: 'hidden' })
  const lengthBox = await spaceLength.boundingBox()
  const widthBox = await spaceWidth.boundingBox()
  assert.ok(lengthBox.y < widthBox.y && widthBox.x < lengthBox.x, '外接长在上方，外接宽沿左侧')
  await page.getByRole('button', { name: '旋转场景视图' }).click()
  const rotatedLengthBox = await spaceLength.boundingBox()
  const rotatedWidthBox = await spaceWidth.boundingBox()
  assert.ok(rotatedLengthBox.height > rotatedLengthBox.width && rotatedWidthBox.width > rotatedWidthBox.height, '旋转后两组毫米尺寸跟随对应方向')
  await page.getByRole('button', { name: '复位场景视图' }).click()
  await toggleDimensions.click()
  await spaceLength.waitFor({ state: 'detached' })
  await spaceWidth.waitFor({ state: 'detached' })
  assert.equal(await designCanvas.getByText(/^尺寸（毫米）/).count(), 0, '关闭图上尺寸标注后没有重复的宽深读数')
  await toggleDimensions.click()
  await spaceLength.waitFor()
  await spaceWidth.waitFor()
  for (const width of [1440, 1024, 900]) {
    await page.setViewportSize({ width, height: 900 })
    await designCanvas.locator('[data-id="A"]').click()
    await page.getByTestId('rotate-selection').click({ trial: true, timeout: 3000 })
    await page.getByLabel('家具旋转角度（度，顺时针为正）').click({ trial: true, timeout: 3000 })
  }
  await page.setViewportSize({ width: 1800, height: 1150 })
  await page.getByTestId('tab-product-selection').click()
  const furniture = id => page.getByTestId('office-design-canvas').locator(`[data-id="${id}"]`)
  assert.equal(await page.getByText('已排家具', { exact: true }).count(), 0, '产品选型不再显示已排家具模块')
  const readDraft = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const originalNeighbor = (await readDraft()).objects.find(item => item.id === 'C')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    Object.assign(store.objects.find(item => item.id === 'C'), { x: 5800, layoutConfirmed: false })
    store.saveLocal()
  })
  await furniture('A').click({ button: 'right' })
  const sizeDialog = page.getByTestId('furniture-size-dialog')
  await sizeDialog.waitFor()
  const sizeWidth = sizeDialog.locator('input').first()
  await sizeWidth.fill('1250')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.waitFor({ state: 'detached' })
  const resized = (await readDraft()).objects
  assert.equal(resized.find(item => item.id === 'A').w, 1250, '其他家具越界不阻断与其无冲突的单件尺寸编辑')
  assert.equal(resized.find(item => item.id === 'C').x, 5800, '单件尺寸编辑不移动其他家具')
  await page.evaluate(neighbor => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    Object.assign(store.objects.find(item => item.id === 'C'), neighbor)
    store.saveLocal()
  }, originalNeighbor)
  await furniture('A').click({ button: 'right' })
  await sizeDialog.waitFor()
  await sizeWidth.fill('1200')
  await sizeDialog.getByRole('button', { name: '应用尺寸' }).click()
  await sizeDialog.waitFor({ state: 'detached' })

  // 复制家具保留原名称，并仍归入原同名同尺寸组。
  await furniture('B').click({ button: 'right' })
  await sizeDialog.waitFor()
  await page.getByTestId('size-dialog-duplicate').click()
  const copied = (await readDraft()).objects.find(item => item.kind === 'furniture' && item.zoneId === 'Z' && !['A', 'B', 'C'].includes(item.id))
  assert.deepEqual([copied.x, copied.y], [2700, 700], '复制件按 +200mm 偏移复制画布选中的 B')
  assert.equal(copied.label, '共享职员桌', '复制件保留原名称，不追加副本后缀')
  const strip = page.getByTestId('canvas-furniture-strip')
  assert.equal(await strip.locator('[data-testid^="furniture-strip-item-"]').count(), 2, '复制件不新增底部选品槽位')
  assert.equal(await page.getByTestId('furniture-strip-item-A').locator('span').first().textContent(), '3', '原底部槽位数量包含复制件')
  assert.equal(await page.getByTestId(`furniture-group-badge-${copied.id}`).textContent(), '1-3', '复制件使用原组的子序号角标')
  await sizeDialog.getByRole('button', { name: '关闭', exact: true }).click()
  await sizeDialog.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.equal((await readDraft()).objects.filter(item => item.kind === 'furniture' && item.zoneId === 'Z').length, 3)

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'A').productId = 'OLD-MODULE-PRODUCT'
    store.cart = [{ id: 'OLD-MODULE-LINE', productId: 'OLD-MODULE-PRODUCT', zoneId: 'Z', zoneName: '推荐测试空间', qty: 1 }]
    store.saveLocal()
  })
  const beforeReplace = await readDraft()
  await furniture('A').click({ button: 'right' })
  await sizeDialog.getByRole('button', { name: '原位换图例' }).click()
  await sizeDialog.getByLabel('新家具图例').selectOption('desk-l')
  assert.deepEqual((await readDraft()).objects, beforeReplace.objects, '选择图例后须明确应用')
  await sizeDialog.getByRole('button', { name: '应用替换' }).click()
  await sizeDialog.waitFor({ state: 'detached' })
  const replaced = await readDraft()
  const previous = beforeReplace.objects.find(item => item.id === 'A')
  const replacement = replaced.objects.find(item => item.id === 'A')
  assert.equal(replacement.furnitureTemplateId, 'desk-l')
  assert.deepEqual([replacement.x + replacement.w / 2, replacement.y + replacement.h / 2, replacement.rotation],
    [previous.x + previous.w / 2, previous.y + previous.h / 2, previous.rotation], '二维原位换图例保留实例中心与朝向')
  assert.equal(replacement.productId, '')
  assert.equal(replacement.layoutConfirmed, false)
  assert.equal(replaced.cart.length, 0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  assert.deepEqual((await readDraft()).objects, beforeReplace.objects, '撤销恢复原图例与选品')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'A').productId = ''
    store.cart = []
    store.saveLocal()
  })
  await page.screenshot({ path: outDir + '/00-product-layout-editor.png', animations: 'disabled' })
  await page.getByRole('button', { name: '确认当前排版', exact: true }).click()
  const panel = page.getByTestId('module-product-recommendations')
  const card = id => panel.locator('[data-product-id="' + id + '"]')
  const matchingModule = panel.getByLabel('匹配单位模块')
  await card('EXACT').waitFor()
  assert.equal(await matchingModule.inputValue(), 'A', '进入推荐时使用画布已选的家具')
  assert.equal(await page.getByText('区域说明', { exact: true }).count(), 0, '推荐页隐藏空区域说明')
  const correctionNote = '历史编辑与本次墙线轮廓不一致，未自动套用；历史草稿已保留'
  await page.evaluate(note => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'Z').note = note
  }, correctionNote)
  await page.getByText('区域说明', { exact: true }).waitFor()
  await page.getByText(correctionNote, { exact: true }).waitFor()
  assert.equal(await page.getByText('布局状态', { exact: true }).count(), 0, '推荐页不重复显示布局状态')
  assert.equal(await panel.getByText('当前家具', { exact: true }).count(), 0, '家具下拉不再重复显示标签')
  assert.equal(await panel.getByText(/按品类相关性和尺寸贴合度排序/).count(), 0, '不再显示排序规则说明')
  await panel.getByText('1 个在售规格缺少可靠宽深，补核后可参与匹配。', { exact: true }).waitFor()
  await panel.getByText('款式偏好与参考图', { exact: true }).click()
  await panel.getByLabel('款式描述').fill('浅木色、黑色细脚')
  await panel.getByLabel('楼层参考图').selectOption(floorPhoto)
  const rankByPreference = panel.getByRole('button', { name: '按偏好排序' })
  const rankSuccess = panel.getByRole('status').filter({ hasText: '已按款式偏好排序。' })
  await rankByPreference.click()
  await rankSuccess.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-testid="module-product-recommendations"] [data-product-id]')?.getAttribute('data-product-id') === 'OFFICE-LOCAL-MEDIUM')
  await page.screenshot({ path: `${outDir}/06-style-ranking.png` })
  assert.equal(styleQueries.at(-1).description, '浅木色、黑色细脚')
  assert.equal((await panel.locator('[data-product-id]').first().getAttribute('data-product-id')), localSku)
  await card(localSku).getByText(/本地商品/).waitFor()
  assert.equal(await card(localSku).getByRole('link', { name: '详情' }).getAttribute('href'), '/products/local/LOCAL-MASTER?from=catalog')
  await card('EXACT').waitFor()
  assert.equal(await panel.getByTestId('color-group').count(), 0, '颜色分组不能改写款式排序')
  const styleCandidates = () => panel.locator('[data-product-id]').evaluateAll(cards => cards.map(item => item.dataset.productId))
  const rankedOrder = await styleCandidates()
  let releaseStyleRanking
  waitForStyleRanking = new Promise(resolve => { releaseStyleRanking = resolve })
  await Promise.all([
    page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/module-recommendations/style')),
    rankByPreference.click(),
  ])
  await panel.getByRole('status').filter({ hasText: '正在为适配的款式排序…' }).waitFor()
  assert.equal(await rankSuccess.count(), 0, '新的排序请求进行中不显示上一轮成功状态')
  releaseStyleRanking()
  waitForStyleRanking = undefined
  await rankSuccess.waitFor()
  assert.deepEqual(await styleCandidates(), rankedOrder, '候选顺序不变时仍明确反馈排序成功')
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await card('EXACT').waitFor()
  await page.waitForTimeout(1000) // Let the existing debounced autosave finish before counting panel writes.
  const savedBeforeRotation = canvasSaves
  await panel.getByLabel('允许旋转 90°').uncheck()
  await card('EXACT').waitFor()
  await panel.getByLabel('允许旋转 90°').check()
  await card('ROTATED').waitFor()
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await card('EXACT').waitFor()
  assert.equal(canvasSaves, savedBeforeRotation, '旋转筛选和重新匹配不能重复写入未变更的画布；推荐仍回源')
  await page.keyboard.press('Escape')
  await panel.getByText('点击画布上的家具，或从上方列表选择。').waitFor()
  assert.equal(await card('EXACT').count(), 0, '清除画布选择时不保留旧候选')
  assert.equal(await panel.getByTestId('color-search').isDisabled(), true)
  assert.equal(await panel.getByTestId('color-filter').isDisabled(), true)
  await furniture('A').click()
  await furniture('B').click({ modifiers: ['Shift'] })
  await furniture('B').click()
  await card(localSku).waitFor()
  assert.equal(await page.getByTestId('tab-style-recommendation').getAttribute('aria-selected'), 'true', '点击画布家具时留在款式推荐')
  assert.equal(await matchingModule.inputValue(), 'B', '规格相同也要定位到实际点中的实例')
  assert.equal(queries.at(-1).moduleId, 'B')
  assert.equal(await panel.getByLabel('同步 2 个同规格模块').isChecked(), false)
  let releaseSelection
  waitForSelection = new Promise(resolve => { releaseSelection = resolve })
  const saving = page.waitForRequest(request => request.url().endsWith('/module-products'))
  await card(localSku).getByRole('button', { name: '应用到当前家具' }).click()
  await saving
  await furniture('C').click()
  await panel.getByText('正在保存刚才的商品选择…').waitFor()
  assert.equal(await matchingModule.inputValue(), 'C')
  assert.equal(await card(localSku).count(), 0, '切换时不展示上一件家具的旧候选')
  releaseSelection()
  waitForSelection = undefined
  await card('SMALL').waitFor()
  assert.equal(queries.at(-1).moduleId, 'C')
  assert.equal(selections[0].moduleId, 'B')
  assert.equal(selections[0].applyToSameModules, false)
  const single = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  assert.equal(single.objects.find(item => item.id === 'A').productId, '')
  assert.equal(single.objects.find(item => item.id === 'B').productId, localSku)
  assert.equal(single.cart.length, 1)
  const selectedOptions = await matchingModule.locator('option').allTextContents()
  assert.ok(selectedOptions.some(text => text.includes('共享职员桌') && text.includes('1,200 × 600 mm') && text.includes('已选 1/2') && !text.includes('已选择')), '同规格模块只选一件时，下拉项显示已选数量')
  assert.ok(selectedOptions.some(text => text.includes('小桌 C') && !text.includes('已选择')), '不同名称或尺寸的下拉项不应标记为已选择')
  // PR #55 评审：保存请求未返回时切换家具，保存失败后旧请求结束必须自动加载当前家具推荐，无需手动重新匹配。
  unavailable = true
  waitForSelection = new Promise(resolve => { releaseSelection = resolve })
  const failingSave = page.waitForRequest(request => request.url().endsWith('/module-products'))
  await card('SMALL').getByRole('button', { name: '应用到当前家具' }).click()
  await failingSave
  await matchingModule.selectOption('A')
  await panel.getByText('正在保存刚才的商品选择…').waitFor()
  releaseSelection()
  waitForSelection = undefined
  await card('EXACT').waitFor()
  assert.equal(queries.at(-1).moduleId, 'A', '保存失败后自动加载切换后家具的推荐')
  assert.equal(await panel.getByRole('alert').count(), 0, '已切换家具时旧保存错误不贴到新家具上')
  const failedSwitch = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  assert.equal(failedSwitch.objects.find(item => item.id === 'C').productId, '', '保存失败不绑定商品')
  assert.equal(failedSwitch.cart.length, 1, '保存失败不新增购物车行')
  unavailable = false
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.push(
      { id: 'HEIGHT-750', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-height-check', label: '同名高度差办公桌', x: 3300, y: 2300, w: 1200, h: 600, heightMm: 750, rotation: 0, productId: '', layoutConfirmed: true },
      { id: 'HEIGHT-900', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'desk-height-check', label: '同名高度差办公桌', x: 4700, y: 2300, w: 1200, h: 600, heightMm: 900, rotation: 0, productId: '', layoutConfirmed: true },
    )
    store.saveLocal()
  })
  await matchingModule.selectOption('HEIGHT-750')
  await card('EXACT').waitFor()
  const queriesBeforeHeightApply = queries.length
  await card('EXACT').getByRole('button', { name: '应用到当前家具' }).click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.objects.find(item => item.id === 'HEIGHT-750')?.productId === 'EXACT'
  })
  assert.equal(queries.length, queriesBeforeHeightApply, '单件应用成功后不得自动重新匹配')
  assert.equal(await card('EXACT').getByTestId('product-applied').isDisabled(), true, '应用成功后按钮就地变为灰色已应用')
  const selectedHeightOption = await matchingModule.locator('option[value="HEIGHT-750"]').textContent()
  const unselectedHeightOption = await matchingModule.locator('option[value="HEIGHT-900"]').textContent()
  assert.match(selectedHeightOption || '', /同名高度差办公桌.*数量：1.*已选 1\/1/, '选中 750mm 高度组后，仅该组显示已选 1/1')
  assert.doesNotMatch(unselectedHeightOption || '', /已选/, '同名同宽深但 900mm 高度组不能串用 750mm 高度组的选品计数')
  const legacyBefore = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const item = store.objects.find(item => item.id === 'A')
    return { productId: item.productId, productSelection: item.productSelection ? JSON.parse(JSON.stringify(item.productSelection)) : null, cart: JSON.parse(JSON.stringify(store.cart)) }
  })
  await page.evaluate(localSku => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const legacy = store.objects.find(item => item.id === 'A')
    legacy.productId = localSku
    legacy.productSelection = { product: null, cartLineId: 'LEGACY-LINE', sourceCanvasRevision: store.canvasRevision }
    store.cart = [{ id: 'LEGACY-LINE', productId: localSku, zoneId: 'Z', zoneName: '推荐测试空间', qty: 1 }]
    store.saveLocal()
  }, localSku)
  await matchingModule.selectOption('A')
  await card('EXACT').waitFor()
  const legacyOption = await matchingModule.locator('option:checked').textContent()
  assert.match(legacyOption || '', /已选 1\/2/, '旧快照商品详情为空时，有效购物车行仍应计入已选数量')
  assert.deepEqual(errors, [], `旧快照 product=null 不应触发页面异常：${errors.join('; ')}`)
  assert.ok(!runtimeErrors.some(error => error.includes("Cannot read properties of null")), `旧快照 product=null 不应读取商品详情：${runtimeErrors.join('; ')}`)
  await page.evaluate(previous => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const item = store.objects.find(item => item.id === 'A')
    item.productId = previous.productId
    item.productSelection = previous.productSelection
    store.cart = previous.cart
    store.saveLocal()
  }, legacyBefore)
  await matchingModule.selectOption('A')
  await card('EXACT').waitFor()
  assert.equal(await furniture('A').locator('.manual-furniture-glyph.selected').count(), 1)
  await page.setViewportSize({ width: 1600, height: 900 })
  const recommendationList = panel.locator('div.flex-1.overflow-auto')
  await page.waitForTimeout(100)
  const scrollMetrics = await recommendationList.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }))
  assert.ok(scrollMetrics.clientHeight > 0 && scrollMetrics.clientHeight < 900, '推荐列表必须受侧栏剩余高度约束')
  assert.ok(scrollMetrics.scrollHeight > scrollMetrics.clientHeight, '多候选时应形成列表内部滚动区域')
  await recommendationList.hover()
  await page.mouse.wheel(0, 600)
  await page.waitForFunction(element => element.scrollTop > 0, await recommendationList.elementHandle(), { timeout: 2000 })
  assert.ok(await recommendationList.evaluate(element => element.scrollTop > 0), '滚轮必须实际滚动推荐列表')
  await recommendationList.evaluate(element => { element.scrollTop = 0 })

  // LAYOUT-044：矮视口（等价于浏览器高倍缩放）下的面板滚动兜底
  // 应用外壳约定最小有效高度 600px（app.vue min-h-[600px]），此处用 620px 验证降级行为
  const tierTops = await page.getByTestId('tier-row').locator('button').evaluateAll(buttons => buttons.map(button => button.offsetTop))
  assert.equal(new Set(tierTops).size, 1, '四个尺寸档位按钮必须位于同一行')
  await page.setViewportSize({ width: 1280, height: 620 })
  await page.waitForTimeout(200)
  assert.ok(await recommendationList.evaluate(element => element.clientHeight) >= 160, '矮视口下推荐列表必须保留至少 160px 保底高度')
  const proposalBox = await page.getByRole('link', { name: /生成整体方案/ }).boundingBox()
  assert.ok(proposalBox && proposalBox.y >= 0 && proposalBox.y + proposalBox.height <= 621, '结算条必须在矮视口内完整可见（钉底）')
  const fallback = page.getByTestId('sidebar-fallback-scroll')
  const fallbackMetrics = await fallback.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }))
  assert.ok(fallbackMetrics.scrollHeight > fallbackMetrics.clientHeight, '矮视口下兜底滚动层必须可滚动以触达被挤出的筛选区')
  await fallback.evaluate(element => { element.scrollTop = 120 })
  assert.ok(await fallback.evaluate(element => element.scrollTop > 0), '兜底滚动层必须实际可滚动')
  await page.screenshot({ path: outDir + '/03-narrow-viewport-fallback.png', animations: 'disabled' })
  const previewTrigger = card('EXACT').getByTestId('product-image-trigger')
  await previewTrigger.locator('img').evaluate(image => image.decode())
  await previewTrigger.hover()
  assert.equal(await previewTrigger.getAttribute('data-preview-mode'), 'click', '正常卡片放不进中央画布时切换到点击预览')
  assert.equal(await page.getByTestId('product-hover-preview').count(), 0, '窄画布不再显示整体缩小的悬停卡片')
  await previewTrigger.click()
  const detailPreview = page.getByTestId('product-detail-preview')
  await detailPreview.waitFor()
  assert.equal(await detailPreview.getByTestId('preview-price').evaluate(element => getComputedStyle(element).fontSize), '22px', '点击预览中的价格保持原始字号')
  assert.equal(await detailPreview.locator('.pip-detail-side').evaluate(element => getComputedStyle(element).transform), 'none', '点击预览的数据栏不做整体缩放')
  await page.screenshot({ path: outDir + '/04-narrow-canvas-click-preview.png', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 400 })
  await page.waitForTimeout(150)
  const mobilePreviewBody = detailPreview.locator('.pip-detail-body')
  const mobilePreviewMetrics = await mobilePreviewBody.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }))
  assert.ok(mobilePreviewMetrics.scrollHeight > mobilePreviewMetrics.clientHeight, '小窗口预览放不下时滚动而不是缩小文字')
  await mobilePreviewBody.evaluate(element => { element.scrollTop = 80 })
  assert.ok(await mobilePreviewBody.evaluate(element => element.scrollTop > 0), '小窗口预览内容必须实际可滚动')
  assert.equal(await detailPreview.getByTestId('preview-price').evaluate(element => getComputedStyle(element).fontSize), '22px', '小窗口滚动后价格字号仍保持不变')
  await page.screenshot({ path: outDir + '/05-small-window-scroll-preview.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  assert.equal(await detailPreview.count(), 0, 'Esc 关闭点击预览')
  await card('EXACT').waitFor()
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.waitForTimeout(200)
  await previewTrigger.hover()
  assert.equal(await previewTrigger.getAttribute('data-preview-mode'), 'hover', '正常卡片能完整放入画布时保留悬停预览')
  assert.equal(await page.getByTestId('product-hover-preview').count(), 1, '宽屏正常显示悬停预览')
  await page.mouse.move(0, 0)
  await previewTrigger.dispatchEvent('pointerenter', { pointerType: 'touch' })
  assert.equal(await previewTrigger.getAttribute('data-preview-mode'), 'click', '触屏指针始终使用点击预览')
  assert.equal(await page.getByTestId('product-hover-preview').count(), 0, '触屏不打开悬停浮层')
  await previewTrigger.focus()
  await page.keyboard.press('Enter')
  await detailPreview.waitFor()
  await detailPreview.getByRole('button', { name: '关闭图片预览' }).click()
  assert.equal(await detailPreview.count(), 0, '关闭按钮关闭键盘打开的预览')
  assert.equal(await card('ROTATED').count(), 1)
  assert.match(await card('ROTATED').innerText(), /需旋转 90°/)
  assert.equal(await panel.getByText('推荐品类：办公桌', { exact: true }).count(), 0, '不再重复显示推荐品类与尺寸范围')
  assert.match(await card('ROTATED').getByTestId('product-relevance').innerText(), /适配度 .*六维标签相关/)
  const rankedIds = await panel.locator('[data-product-id]').evaluateAll(cards => cards.map(item => item.dataset.productId))
  assert.ok(rankedIds.indexOf('SMALL') < rankedIds.indexOf('ROTATED'), '界面保留服务端的综合分顺序')
  assert.equal(await card('QUOTE').getByRole('button', { name: '待补报价' }).isDisabled(), true)
  assert.equal(await panel.getByText('四人工位组合', { exact: true }).count(), 0)

  const colorSearch = panel.getByTestId('color-search')
  const colorFilter = panel.getByTestId('color-filter')
  const visibleIds = () => panel.locator('[data-product-id]').evaluateAll(cards => cards.map(item => item.dataset.productId))
  const queryCount = queries.length
  await colorFilter.selectOption('TONE:DARK')
  assert.deepEqual(new Set(await visibleIds()), new Set(['EXACT', 'SMALL', 'ROTATED']))
  assert.equal(await card(localSku).count(), 0)
  assert.match(await card('EXACT').getByTestId('product-color').innerText(), /深色/)
  await page.screenshot({ path: outDir + '/01-color-dark-filter.png', animations: 'disabled' })
  await colorFilter.selectOption('TONE:LIGHT')
  assert.deepEqual(new Set(await visibleIds()), new Set([localSku, 'QUOTE']))
  await colorFilter.selectOption('PRIMARY:月影胡桃')
  assert.deepEqual(await visibleIds(), ['SMALL'])
  await colorFilter.selectOption('ALL')
  await colorSearch.fill('胡桃')
  assert.deepEqual(new Set(await visibleIds()), new Set([localSku, 'SMALL', 'ROTATED']))
  await colorSearch.fill(' 胡　桃 ')
  assert.deepEqual(new Set(await visibleIds()), new Set([localSku, 'SMALL', 'ROTATED']), '搜索忽略首尾、半角和全角空格')
  await colorSearch.fill('api')
  assert.deepEqual(new Set(await visibleIds()), new Set(['EXACT', localSku, 'SMALL', 'ROTATED', 'QUOTE']))
  await colorSearch.fill('ＡＰＩ')
  assert.deepEqual(new Set(await visibleIds()), new Set(['EXACT', localSku, 'SMALL', 'ROTATED', 'QUOTE']), '搜索忽略大小写和全半角')
  await colorSearch.fill('核桃')
  assert.deepEqual(await visibleIds(), ['ROTATED'])
  await colorSearch.fill('白色')
  assert.deepEqual(new Set(await visibleIds()), new Set([localSku, 'QUOTE']))
  await colorSearch.fill('爱马仕橙')
  assert.deepEqual(await visibleIds(), ['QUOTE'])
  await colorSearch.fill('胡桃')
  await colorFilter.selectOption('TONE:LIGHT')
  assert.deepEqual(await visibleIds(), [localSku])
  await panel.getByRole('button', { name: /^≥85%/ }).click()
  await panel.getByText('当前颜色或搜索条件下无商品。').waitFor()
  await panel.getByRole('button', { name: '清空颜色与搜索' }).click()
  assert.equal(await colorSearch.inputValue(), '')
  assert.equal(await colorFilter.inputValue(), 'ALL')
  await panel.getByRole('button', { name: /^全部 \s*\(/ }).click()
  await colorFilter.selectOption('TONE:UNKNOWN')
  assert.equal(await panel.locator('[data-product-id]').count(), 30, '无颜色候选进入未分类')
  await colorFilter.selectOption('ALL')
  assert.equal(queries.length, queryCount, '颜色筛选和搜索不得重新请求推荐接口')
  const uniqueIds = await visibleIds()
  assert.equal(new Set(uniqueIds).size, uniqueIds.length, '组合色商品不得重复展示')

  await panel.getByRole('button', { name: /^<60%/ }).click()
  assert.equal(await panel.locator('[data-product-id]').count(), 1)
  assert.equal(await card('SMALL').count(), 1)
  assert.deepEqual(await colorFilter.locator('optgroup option').allTextContents(), ['月影胡桃 (1)'])
  await panel.getByRole('button', { name: /^全部 \s*\(/ }).click()
  await page.screenshot({ path: outDir + '/01-size-tiers.png', animations: 'disabled' })
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects)
  await panel.getByLabel('同步 2 个同规格模块').check()
  assert.equal(await card('EXACT').getByRole('button', { name: '应用到 2 个模块' }).isEnabled(), true, '作用范围只绑定部分模块时不得显示已应用')
  const queriesBeforeBatchApply = queries.length
  const idsBeforeBatchApply = await visibleIds()
  await card('EXACT').getByRole('button', { name: '应用到 2 个模块' }).click()
  await panel.getByText('已为 2 个模块匹配商品，模块占地保持不变').waitFor()
  assert.equal(queries.length, queriesBeforeBatchApply, '批量应用成功后不得自动重新匹配')
  assert.equal(await card('EXACT').getByTestId('product-applied').isDisabled(), true, '作用范围全部绑定后按钮显示已应用')
  assert.deepEqual(await visibleIds(), idsBeforeBatchApply, '应用成功后推荐列表与顺序保持不变')
  let state = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  for (const id of ['A','B']) {
    const item = state.objects.find(item => item.id === id), old = before.find(item => item.id === id)
    for (const key of ['w','h','x','y','rotation','layoutConfirmed']) assert.deepEqual(item[key], old[key])
    assert.equal(item.productId, 'EXACT')
  }
  assert.equal(state.cart.filter(item => ['module-A', 'module-B'].includes(item.id)).length, 2, '同步同规格后仅为 A/B 新增两条目标购物车行')
  assert.equal(state.cart.find(item => item.id === 'module-HEIGHT-750')?.productId, 'EXACT', '高度回归场景的已选商品保持独立存在')
  assert.equal(state.cart.length, 3, '购物车包含高度回归场景的一条既有选品及 A/B 两条同步选品')
  assert.equal(state.cart.every(item => item.qty === 1), true)
  const fullySelectedOptions = await matchingModule.locator('option').allTextContents()
  assert.ok(fullySelectedOptions.some(text => text.includes('共享职员桌') && text.includes('1,200 × 600 mm') && text.includes('已选 2/2')), '同规格模块全部选中时，下拉项显示完整已选数量')
  assert.deepEqual(state.objects.find(item => item.id === 'OTHER'), before.find(item => item.id === 'OTHER'))
  assert.equal(selections.at(-1)?.applyToSameModules, true)
  unavailable = true
  await card(localSku).getByRole('button', { name: '应用到 2 个模块' }).click()
  await panel.getByRole('alert').filter({ hasText: '商品已下架' }).waitFor()
  state = await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  assert.equal(state.cart.every(item => item.productId === 'EXACT'), true)
  unavailable = false
  // 替换：选择另一商品后，新商品显示已应用，原商品恢复可点击。
  await card(localSku).getByRole('button', { name: '应用到 2 个模块' }).click()
  await panel.getByText('已为 2 个模块匹配商品，模块占地保持不变').waitFor()
  assert.equal(await card(localSku).getByTestId('product-applied').isDisabled(), true, '替换后新商品显示已应用')
  assert.equal(await card('EXACT').getByRole('button', { name: '应用到 2 个模块' }).isEnabled(), true, '替换后原商品恢复可点击')
  delayA = true
  await panel.getByLabel('允许旋转 90°').uncheck()
  await page.waitForTimeout(350)
  await furniture('C').click()
  await card('SMALL').waitFor()
  await page.waitForTimeout(1000)
  assert.equal(await card('EXACT').count(), 0)
  assert.equal(await matchingModule.inputValue(), 'C')
  products.push({
    ...products.find(product => product.id === 'SMALL'),
    id: 'LOCAL-VARIANT', rspuId: 'OFFICE-LOCAL-LOCAL-DESK', variantId: 'LOCAL-VARIANT',
    name: '本地办公桌', price: 0,
  })
  await panel.getByRole('button', { name: '重新匹配' }).click()
  const localCard = card('LOCAL-VARIANT')
  await localCard.getByText('待报价', { exact: false }).first().waitFor()
  assert.equal(await localCard.getByRole('link', { name: '详情' }).getAttribute('href'), '/products/local/LOCAL-DESK?from=catalog')
  await localCard.getByRole('button', { name: '应用到当前家具' }).click()
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'))
    return saved.objects.some(item => item.id === 'C' && item.productId === 'LOCAL-VARIANT')
  })
  assert.equal(selections.at(-1)?.productId, 'LOCAL-VARIANT')
  empty = true
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await panel.getByText(/暂无品类相关且尺寸可容纳的在售商品/).waitFor()
  await panel.getByText('另有 1 个在售规格缺少可靠宽深，补核尺寸后可参与匹配。').waitFor()
  assert.equal(await panel.getByRole('link', { name: '查看商品库' }).getAttribute('href'), '/products')
  assert.equal(await panel.locator('[data-product-id]').count(), 0)
  empty = false
  allMissingDimensions = true
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await panel.getByText('当前 3 个在售规格缺少可靠宽深，无法参与尺寸匹配，请先补核商品尺寸。').waitFor()
  assert.equal(await panel.getByText(/暂无品类相关且尺寸可容纳的在售商品/).count(), 0)
  assert.equal(await panel.getByRole('link', { name: '查看商品库' }).getAttribute('href'), '/products')
  allMissingDimensions = false
  noCatalog = true
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await panel.getByText('暂无符合推荐条件的在售规格，请核对商品和规格的在售状态。').waitFor()
  assert.equal(await panel.getByRole('link', { name: '查看商品库' }).getAttribute('href'), '/products')
  fail = true
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await panel.getByRole('alert').filter({ hasText: '推荐服务暂不可用' }).waitFor()
  await page.screenshot({ path: outDir + '/02-empty-error.png', animations: 'disabled' })
  fail = false; noCatalog = false; empty = false; stall = true
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await panel.getByRole('alert').filter({ hasText: '服务响应超时，请重试' }).waitFor({ timeout: 20_000 })
  assert.equal(await panel.getByText('正在读取真实商品规格…').count(), 0, '超时必须结束无限加载')
  stall = false
  await panel.getByRole('button', { name: '重新匹配' }).click()
  await card('SMALL').waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(item => item.id === 'A').y = 3400
    store.unconfirmLayout('Z')
    store.saveLocal()
  })
  await page.getByTestId('tab-product-selection').click()
  await furniture('A').click()
  await page.getByRole('button', { name: '确认当前排版', exact: true }).click()
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')).objects.filter(item => item.kind === 'furniture' && item.zoneId === 'Z').every(item => item.layoutConfirmed)), '座椅侧净空不足不阻止确认')
  await page.getByTestId('layout-review-notice').waitFor()
  assert.match(await page.getByTestId('layout-review-notice').innerText(), /座椅一侧离墙净空不足 560mm，请现场复核/)
  // 产品方案窄屏上，长房名在顶部标题展示，画布仍可结束放置。
  const longRoomName = 'W'.repeat(40)
  saved.objects.find(item => item.id === 'Z').name = longRoomName
  await page.evaluate(name => {
    const key = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
    const draft = JSON.parse(localStorage.getItem(key))
    draft.objects.find(item => item.id === 'Z').name = name
    localStorage.setItem(key, JSON.stringify(draft))
  }, longRoomName)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(baseUrl + '/canvas?mode=design&view=products&zoneId=Z&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.locator('.scheme-header').getByRole('heading', { name: longRoomName, exact: true }).waitFor()
  assert.equal(await designCanvas.getByText(longRoomName, { exact: true }).count(), 0)
  assert.equal(await page.getByTestId('design-workflow-sidebar').getByText(longRoomName, { exact: true }).count(), 0)
  assert.equal(await page.getByLabel('布局房间类型').count(), 0)
  const canvasBeforePlacement = await designCanvas.boundingBox()
  const placing = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.beginFurniturePlacement('Z', 'desk-straight', 1200, 600)
  })
  assert.equal(placing, true)
  const placementHint = canvasStatus.getByText(/^点击空间内逐件放置/)
  await placementHint.waitFor()
  assert.equal(await canvasStatus.evaluate(element => element.getBoundingClientRect().height), 0, '显示提示时状态区不占画布高度')
  assert.deepEqual(await designCanvas.boundingBox(), canvasBeforePlacement, '放置提示出现时画布位置和尺寸保持稳定')
  await page.getByTestId('canvas-stop-placement').click({ timeout: 3000 })
  await placementHint.waitFor({ state: 'detached' })
  assert.deepEqual(await designCanvas.boundingBox(), canvasBeforePlacement, '收起提示时画布位置和尺寸保持稳定')
  assert.equal((await readDraft()).objects.find(item => item.id === 'Z').zoneType, 'OPEN_OFFICE', '房间分类随现有草稿保留')
  assert.deepEqual(errors, [])
  console.log('模块尺寸推荐 UI 通过：双向联动、单件及同规格应用、旧响应拦截、几何保留、尺寸及颜色筛选、本地缺价绑定、公共缺价和下架处理、空结果与失败。全部 API 模拟。')
} catch (failure) {
  if (page) await page.screenshot({ path: outDir + '/failure.png', animations: 'disabled' }).catch(() => {})
  throw failure
} finally {
  if (browser) await browser.close()
  app.kill('SIGTERM')
  await Promise.race([once(app, 'exit').catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))])
}
