import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://localhost:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], { cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore' })
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII=', 'base64')
const floorId = 'OFLR-RENDER'
const projectId = 'OPRJ-RENDER'
const bananaModel = 'opaque-render-id'
const fixedCapabilities = { fixedScene: true, decoration: true, decorProducts: true, preserveLayout: false,
  instanceAudit: false, promptExtend: 'AUTOMATIC', seed: false, background: true, maxReferences: 3 }
const modelOptions = [
  { id: 'qwen-image-3.0', label: 'qwen-image-3.0', format: 'dashscope', capabilities: { fixedScene: false,
    decoration: false, decorProducts: false, preserveLayout: true, instanceAudit: true, promptExtend: 'DIRECT', seed: true, background: false, maxReferences: 3 } },
  { id: 'MiniMax-H3-Image', label: 'MiniMax-H3-Image', format: 'minimax', capabilities: fixedCapabilities },
  { id: bananaModel, label: 'gemini-nano-banana-3', format: 'openAI', alternateFormat: 'minimax',
    capabilities: { ...fixedCapabilities, decorOrientationPlan: true, promptExtend: 'NONE', maxReferences: 16 } },
]
const storageKey = 'rsdp-office-v01:MOCK-USER:' + floorId
const zone = { id: 'ROOM-X', kind: 'zone', x: -6000, y: -4000, w: 6000, h: 4000, name: '效果预览办公室', zoneType: 'OPEN_OFFICE', seats: 4, note: '', tone: 'sand', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', polygon: [[-6000, -4000], [0, -4000], [0, -2000], [-2000, -2000], [-2000, 0], [-6000, 0]] }
const furniture = { id: 'F1', kind: 'furniture', zoneId: zone.id, x: -5500, y: -3500, w: 1200, h: 600, rotation: 90, productId: '', label: '职员直线桌', furnitureTemplateId: 'desk-straight', layoutConfirmed: false }
let saved = { revision: 3, mode: 'design', designZoneId: zone.id, objects: [zone, furniture], files: [], blank: false }
let boundProduct = false
let jobs = [], submissions = [], polls = 0, mode = 'RUNNING', failedSubmission = false, loseFirstResponse = true
let locationAttempts = 0, qualityAttempts = 0
let canvasGate
let spacingReads = 0
const catalogReads = []
let catalogPrice = 14800, catalogGate, catalogFailure = false
const byChange = new Map(), attemptedIds = []
let browser, page
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined, args: ['--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  await context.addInitScript(() => Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true }))
  await context.addInitScript(() => {
    window.EventSource = class extends EventTarget {
      constructor(url) {
        super()
        this.url = url
        window.priceSource = this
        queueMicrotask(() => this.dispatchEvent(new Event('open')))
      }
      close() { this.closed = true }
    }
  })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER', workspaceType: 'DEALER' } } }))
  await context.route('**/api/v1/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname
    const respond = (data, code = 200, message = 'success') => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code, message, data }) })
    if (path === '/api/v1/office/products') {
      assert.equal(url.searchParams.get('floorId'), floorId)
      catalogReads.push(url.searchParams.get('selectedOnly') === 'true' ? 'selected' : 'full')
      const price = catalogPrice
      await catalogGate
      if (catalogFailure) return respond(null, 503, '核价失败')
      return respond([{ id: 'SKU-SELECTED', name: '目录新名称', price, projectPriced: true }])
    }
    if (path === '/api/v1/office/projects') return respond([{ projectId, name: '效果图测试', leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, floors: [{ projectId, floorId, name: '1F' }] }])
    if (path.endsWith('/canvas')) {
      if (req.method() === 'PUT') {
        saved = req.postDataJSON()
        await canvasGate
      }
      return respond(saved)
    }
    if (path.endsWith('/render-previews/models')) return respond({ models: modelOptions.map(option => option.id), options: modelOptions })
    if (path.endsWith('/render-previews/layout-spacing')) {
      assert.equal(req.method(), 'GET')
      assert.equal(url.searchParams.get('zoneId'), zone.id)
      spacingReads++
      const snapshot = {
        zone: { id: zone.id, name: zone.name, zoneType: zone.zoneType, reviewUnit: zone.reviewUnit, evidenceKind: zone.evidenceKind, polygon: zone.polygon },
        furniture: [{ id: furniture.id, zoneId: zone.id, x: furniture.x + (spacingReads === 1 ? 1 : 0), y: furniture.y,
          w: furniture.w, h: furniture.h, rotation: furniture.rotation, label: furniture.label, furnitureTemplateId: furniture.furnitureTemplateId,
          productId: furniture.productId }],
      }
      return respond({ snapshot, spacing: { version: 'furniture-spacing-v1', unit: 'mm', modules: [{ referenceId: 'F1', furnitureId: 'F1' }],
        adjacent: [], joinedRows: [], description: '' } })
    }
    if (path.endsWith('/render-previews')) {
      if (req.method() === 'GET') return respond(jobs)
      const body = req.postDataJSON()
      assert.ok(modelOptions.some(option => option.id === body.model), '每次生图必须提交明确模型实例 ID')
      attemptedIds.push(body.clientChangeId)
      if (byChange.has(body.clientChangeId)) return respond(byChange.get(body.clientChangeId))
      submissions.push(body)
      assert.equal(body.expectedSnapshot.zone.id, zone.id)
      assert.equal(body.expectedSnapshot.zone.polygon.length, 6)
      assert.equal(body.expectedSnapshot.furniture[0].rotation, 90)
      assert.equal(body.expectedSnapshot.furniture[0].productId, boundProduct ? 'SKU-SELECTED' : '')
      if (boundProduct) {
        assert.equal(body.expectedSnapshot.furniture[0].productSelection.product.id, 'SKU-SELECTED')
        assert.equal(body.expectedSnapshot.furniture[0].productSelection.product.price, undefined)
      }
      assert.equal(body.expectedSnapshot.furniture[0].layoutConfirmed, undefined)
      assert.deepEqual(body.expectedSnapshot.furniture[0].x, saved.objects[1].x)
      assert.equal(body.viewImage, undefined, '所有入口均使用已保存排版作为引用')
      assert.equal(body.view, 'AUTO')
      assert.equal(body.style, undefined, '生成请求不应指定装修风格')
      const job = { previewId: 'RPRE-' + submissions.length, zoneId: zone.id, zoneName: zone.name, canvasRevision: body.canvasRevision, purpose: 'CONCEPT_PREVIEW',
        model: body.model, style: '自动风格', view: body.view, instructions: body.instructions, snapshot: body.expectedSnapshot,
        generationTiming: {requestStartedAt:Date.now()-65000,submittedAt:Date.now()-60000,providerCompletedAt:Date.now()-5000,readyAt:Date.now(),totalMs:65000,preparationMs:1000,submitMs:4000,providerMs:55000,downloadMs:5000},
        generationExperiment: body.promptMode ? {promptMode:body.promptMode,promptVersion:body.promptMode==='CONCISE_V11'?'visual-task-v1':'technical-v10',referenceMode:body.referenceMode,promptExtend:body.promptExtend,promptExtendMode:body.promptExtend?'direct':null,seed:body.seed,sampleGroup:body.promptMode==='TECHNICAL_V10'?(body.promptExtend?'E':'A'):body.referenceMode==='GUIDE_PRODUCT'?'C':body.promptExtend?'D':'B',sampleIndex:body.sampleIndex} : undefined,
        status: failedSubmission ? 'FAILED' : 'PENDING', errorMessage: failedSubmission ? '生图鉴权失败，请核对模型调用权限' : null, stale: false,
        layoutContext: {version:'physical-layout-v1',widthMm:6000,depthMm:4000,netAreaM2:20,furnitureCount:1,primaryCount:1,rowCount:1,columnCount:1,wallClearancesMm:{left:500,right:3500,top:500,bottom:700},groupGaps:[],reservedAreas:[],sourceDrawing:{status:'UNAVAILABLE'},openingsKnown:false},
        layoutGuideUrl: '/uploads/render-previews/space-guide.png', planGuideUrl: '/uploads/render-previews/reference.png', productImagesUsed: boundProduct,
        productUnderstanding: boundProduct ? {status:'SUCCEEDED',agentModel:'qwen3-vl-max',generatedCount:1,cacheHits:0,items:[{productId:'SKU-SELECTED',status:'GENERATED',warnings:[]}]} : {status:'NOT_REQUIRED',generatedCount:0,cacheHits:0},
        productReferences: boundProduct ? {
          version:'selected-products-multiview-v10-clean-spatial-observer',
          furnitureBindings:[{referenceId:'F1',furnitureId:'F1',type:'职员桌',location:'空间中间中部',centerX:0,centerY:0,rotation:90,productId:'SKU-SELECTED',productReferenceId:'P1'}],
          spatialControl:{version:'spatial-control-v1',room:{planPolygon1000:[[0,0],[1000,0],[1000,1000],[0,1000]],guidePolygon1000:[[0,0],[1000,0],[1000,1000],[0,1000]]},layoutSemantics:[{description:'严格保持图2所示各家具的相对位置、排列连线和实际间距，不重新组织布局。'}],furniture:[{F:'F1',furnitureId:'F1',P:'P1',worldCenterMm:[0,0],worldSizeMm:[1200,600],worldGroundPolygon:[[-300,-600],[300,-600],[300,600],[-300,600]],rotation:90,heightMm:740,plan:{groundCenter1000:[500,500],groundPolygon1000:[[450,400],[550,400],[550,600],[450,600]]},guide:{groundCenter1000:[500,500],groundPolygon1000:[[450,400],[550,400],[550,600],[450,600]]}}]},
          items:[{referenceId:'P1',productId:'SKU-SELECTED',name:'所选红色桌',variant:'1200×600',imageUrl:'/uploads/images/product.png',imageSha256:'hash',usedImageCount:1,availableImageCount:3,candidateImageCount:3,quantity:1,agentStatus:'GENERATED',images:[{viewId:'IMG-abc'}],candidateImages:[{viewId:'IMG-abc'}],visualProfile:{schemaVersion:'product-visual-profile-v2',agentModel:'qwen3-vl-max',cacheKey:'abcdef1234567890',appearancePrompt:'保持单侧柜体',uncertainties:[],views:[{imageId:'IMG-abc',imageSha256:'hash',view:'FRONT_3Q',imageComposition:'SINGLE_PRODUCT',target:{status:'IDENTIFIED',category:'办公桌',description:'红色单侧柜桌',bbox:[],confidence:0.95},containsNonTargetProducts:false,requiresSubjectIsolation:false,originalImageSuitableForDirectGeneration:true,confidence:0.95,wholeProductVisible:true,suitableAsPrimary:true,warnings:[]}]},furnitureNumbers:[1],furnitureReferenceIds:['F1']}],bindingGuideUrl:'/uploads/render-previews/space-guide-labelled.png',sheetUrls:['/uploads/render-previews/product-board.png']
        } : undefined,
        qualityAudit: { status: 'PASS', furnitureCount: { expected: 1, observed: 1, status: 'PASS' }, layout: { status: 'PASS' }, items: [] },
        referenceUrl: '/uploads/render-previews/reference.png', createdAt: new Date().toISOString() }
      if(body.model==='MiniMax-H3-Image')job.generationExperiment={ ...job.generationExperiment, planHasInstanceLabels:true, sampleGroup:'H3', promptVersion:'visual-task-v2-instance-scene' }
      if(body.sceneReference)job.sourceType='sharedThreeScene'
      if(body.preserveLayout) {
        job.preserveLayout = true
        job.instanceAudit = {status:'FAIL', expectedDesks:1, completeDesks:0, items:[{referenceId:'F1',status:'FAIL',reason:'只有柜体'}]}
        job.layoutSafeImageUrl = '/uploads/render-previews/layout-safe.png'
        job.layoutSafeTone = true
      }
      if (body.decoration) {
        assert.ok(path.endsWith(`/projects/${floorId}/render-previews`))
        assert.equal(req.headers()['x-office-expected-user'], 'MOCK-USER')
        job.generationStage = 'PREPARING'
        job.decoration = body.decoration
        job.sourceType = 'decoratedThreeScene'
        if (body.referenceMode !== 'GUIDE_PRODUCT') {
          job.productImagesUsed = false
          for (const key of ['planGuideUrl', 'referenceUrl', 'productUnderstanding', 'productReferences', 'qualityAudit', 'layoutContext']) delete job[key]
        } else if (job.productReferences) {
          job.productReferences.generationImages = [
            { role: 'DECORATED_THREE_SCENE', url: job.layoutGuideUrl, sha256: 'mock-scene' },
            { role: 'FURNITURE_BINDING_GUIDE', url: job.productReferences.bindingGuideUrl, sha256: 'mock-guide' },
            { role: 'PRODUCT_BOARD', url: job.productReferences.sheetUrls[0], sha256: 'mock-board' },
          ]
          if (body.model === bananaModel) job.productReferences.generationImages.push({ role: 'SEMANTIC_PLAN', url: job.planGuideUrl, sha256: 'mock-plan' })
          if (body.sceneReference.instanceProjections) {
            job.productReferences.productHotspots = { version: 'product-hotspots-v1', coordinateSystem: 'IMAGE_1000', status: 'PENDING', totalCount: 1, locatedCount: 0,
              items: [{ furnitureId: 'F1', furnitureReferenceId: 'F1', productReferenceId: 'P1', productId: 'SKU-SELECTED', status: 'PENDING' }] }
          }
        }
      }
      jobs.unshift(job); byChange.set(body.clientChangeId, job)
      if (loseFirstResponse) { loseFirstResponse = false; return route.abort('failed') }
      return respond(job)
    }
    if (path.endsWith('/instance-audit')) {
      assert.equal(req.method(),'POST')
      const job = jobs.find(item => path.endsWith('/'+item.previewId+'/instance-audit'))
      job.instanceAudit = {status:'FAIL', expectedDesks:1, completeDesks:0, reason:'桌面缺失'}
      return respond(job)
    }
    if (path.endsWith('/product-hotspots/retry')) {
      const job = jobs.find(item => path.endsWith(`/${item.previewId}/product-hotspots/retry`))
      assert.equal(route.request().method(), 'POST')
      assert.deepEqual(route.request().postDataJSON(), {})
      locationAttempts++
      delete job.locationError
      job.locationPending = true
      return respond(job)
    }
    if (path.endsWith('/quality-audit/retry')) {
      const job = jobs.find(item => path.endsWith(`/${item.previewId}/quality-audit/retry`))
      assert.equal(req.method(), 'POST')
      assert.deepEqual(req.postDataJSON(), {})
      qualityAttempts++
      delete job.canRetryQualityAudit
      job.auditPending = true
      job.qualityAuditPending = true
      return respond(job)
    }
    if (path.includes('/render-previews/RPRE-')) {
      polls++
      if (mode === 'ERROR') return respond(null, 400, '暂时无法查询，请稍后重试')
      const job = jobs.find(item => path.endsWith('/' + item.previewId))
      job.status = mode
      if (mode === 'SUCCEEDED') delete job.generationStage
      if (mode === 'SUCCEEDED') job.imageUrl = '/uploads/render-previews/result.png'
      const locations = job.productReferences?.productHotspots
      if (job.auditPending && job.previewId === 'RPRE-NO-LOCATION') {
        delete job.auditPending
        job.qualityAuditPending = false
        job.qualityAudit = { status: 'PASS', model: 'qwen3-vl-max', route: { gatewayHost: 'dashscope.aliyuncs.com' } }
      }
      if (job.locationPending) {
        delete job.locationPending
        if (locationAttempts === 1) {
          job.productReferences.previousProductHotspots = structuredClone(locations)
          Object.assign(locations, { version: 'product-hotspots-v2', batchId: 'new', totalCount: 3, candidateCount: 1, unlocatedCount: 1,
            rawBoxCount: 3, validBoxCount: 2, recoveredCount: 1, reasonCounts: { CONFLICT: 1 },
            requests: [{ source: 'VISION_FULL' }, { source: 'VISION_REGION', rawBoxCount: 1, validBoxCount: 1 },
              { source: 'VISION_REGION', reason: 'RATE_LIMITED' }] })
          const first = locations.items[0]
          first.source = 'VISION_FULL'
          job.productReferences.items.push({ ...job.productReferences.items[0], referenceId: 'P2', productId: 'SKU-MISSING', name: '历史茶几' })
          locations.items.push({ ...first, furnitureId: 'F2', furnitureReferenceId: 'F2', productReferenceId: 'P2', productId: 'SKU-MISSING', status: 'CANDIDATE', source: 'VISION_REGION',
            reason: 'IDENTITY_UNCERTAIN', resultBbox1000: [650, 250, 880, 500] },
            { ...first, furnitureId: 'F3', furnitureReferenceId: 'F3', status: 'UNLOCATED', reason: 'CONFLICT', resultBbox1000: undefined })
          job.qualityAudit = { status: 'FAIL', items: [{ furnitureReferenceId: 'F1', status: 'FAIL' }] }
        } else if (locationAttempts === 2) job.locationError = 'TOKEN_LIMIT'
        else {
          const items = Array.from({ length: 25 }, (_, index) => {
            const left = (index % 5) * 200, top = Math.floor(index / 5) * 200
            return { ...locations.items[0], furnitureId: `F${index + 1}`, furnitureReferenceId: `F${index + 1}`,
              resultBbox1000: [left, top, left + 150, top + 150] }
          })
          items[1].resultBbox1000 = [30, 30, 120, 120]
          items[4].resultBbox1000 = [940, 20, 1000, 130]
          items[24].resultBbox1000 = [950, 950, 956, 956]
          Object.assign(locations, { batchId: 'full-25', status: 'READY', items, totalCount: 25, locatedCount: 25,
            candidateCount: 0, unlocatedCount: 0, rawBoxCount: 25, validBoxCount: 25, recoveredCount: 0,
            reasonCounts: {}, requests: [{ source: 'VISION_FULL' }] })
        }
      }
      if (locations && mode === 'SUCCEEDED') job.imageUrl = '/uploads/render-previews/hotspots.png'
      if (locations?.status === 'PENDING' && mode === 'SUCCEEDED') {
        if (!job.auditPending) job.auditPending = true
        else {
          delete job.auditPending
          job.canRetryLocation = true
          Object.assign(locations, { status: 'READY', locatedCount: 1 })
          Object.assign(locations.items[0], { status: 'LOCATED', source: 'VISION_VERIFIED', resultBbox1000: [210, 300, 590, 680] })
        }
      }
      return respond(job)
    }
    return respond([])
  })
  await context.route('**/uploads/images/product.png', route => route.fulfill({ contentType: 'image/png', body: picture }))
  await context.route('**/uploads/render-previews/**', async route => {
    const headers = { 'Access-Control-Allow-Origin': baseUrl, 'Access-Control-Allow-Credentials': 'true' }
    const request = route.request()
    if (request.resourceType() === 'fetch' && !(await request.headerValue('cookie'))?.includes('RSDP_SESSION=mock')) {
      return route.fulfill({ status: 401, headers, json: { code: 401, message: '请先登录' } })
    }
    const reference = submissions.at(-1)?.sceneReference
    const result = reference?.instanceProjections && request.url().endsWith('/hotspots.png')
      ? Buffer.from(reference.png.split(',')[1], 'base64') : picture
    return route.fulfill({ contentType: 'image/png', headers, body: result })
  })
  page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const open = async () => {
    await page.getByTestId('white-model-confirm-view').click()
    await page.getByRole('region', { name: '单空间效果预览' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('renderExperiment'), '1')
  }
  const openInfo = async () => {
    const info = page.getByTestId('render-result-info')
    await info.waitFor()
    if (!(await info.evaluate(element => element.open))) await info.locator('summary').first().click()
  }
  const canvasUrl = baseUrl + '/product-canvas?zoneId=ROOM-X&floorId=' + floorId + '&renderExperiment=1'
  const selectedUrl = '**/api/v1/office/products?floorId=*&selectedOnly=true'
  let releaseCatalog
  const checkPrices = await context.newPage()
  await checkPrices.clock.install({ time: new Date('2026-12-29T23:59:51+08:00') })
  saved.objects[1] = { ...furniture, productId: 'SKU-SELECTED', productSelection: { product: { id: 'SKU-SELECTED', name: '快照', price: 9999 } } }
  const firstRead = checkPrices.waitForRequest(selectedUrl)
  catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  await checkPrices.goto(canvasUrl + '&render=formal')
  await firstRead
  const priceRow = checkPrices.getByTestId('render-furniture-card-F1')
  await priceRow.getByText('核价中…').waitFor()
  assert.doesNotMatch(await priceRow.innerText(), /9,999/)
  const midnightRead = checkPrices.waitForResponse(selectedUrl)
  catalogGate = undefined
  catalogPrice = 15300
  await checkPrices.clock.fastForward(9000)
  await priceRow.getByText('¥15,300').waitFor()
  await midnightRead
  const stale = checkPrices.waitForResponse(selectedUrl)
  releaseCatalog()
  await (await stale).finished()
  await checkPrices.waitForTimeout(120)
  assert.match(await priceRow.innerText(), /¥15,300/)
  assert.deepEqual(catalogReads, ['selected', 'selected'], '跨日立即重查，旧结果不得覆盖新价格')
  await checkPrices.close()
  const legacy = await context.newPage()
  await legacy.addInitScript(key => sessionStorage.setItem(key, JSON.stringify({ clientChangeId: 'old-unknown' })),
    `rsdp-render-request:MOCK-USER:${floorId}:${zone.id}`)
  await legacy.goto(canvasUrl + '&render=concept', { waitUntil: 'networkidle' })
  await legacy.getByText(/旧请求缺少模型 ID，请先核对历史任务/).waitFor()
  const legacyModel = legacy.getByLabel('生成模型', { exact: true })
  assert.equal(await legacyModel.inputValue(), '')
  const legacySubmit = legacy.getByRole('button', { name: '生成效果预览', exact: true })
  assert.ok(await legacySubmit.isDisabled())
  await legacyModel.selectOption('qwen-image-3.0')
  const cancelNewTask = legacy.waitForEvent('dialog').then(async dialog => {
    assert.match(dialog.message(), /核对历史任务.*新的收费任务/)
    await dialog.dismiss()
  })
  await legacySubmit.click()
  await cancelNewTask
  assert.equal(attemptedIds.length, 0)
  await legacy.close()
  saved.objects[1] = furniture
  catalogReads.length = 0
  catalogPrice = 14800
  await page.goto(canvasUrl + '&render=concept', { waitUntil: 'networkidle' })
  await page.getByTestId('render-view-preview').getByText(/尚未保存 3D 视角/).waitFor()
  assert.deepEqual(catalogReads, ['selected'], '直接打开效果图不加载完整目录')
  await page.evaluate(url => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.replace(url), canvasUrl.slice(baseUrl.length))
  await page.getByTestId('white-model-preview').waitFor()
  await page.waitForLoadState('networkidle')
  assert.deepEqual(catalogReads, ['selected', 'full'], '退出效果图需要补齐完整目录')
  await open()
  await page.getByText('尚无效果预览', { exact: true }).waitFor()
  assert.equal(catalogReads.length, 2, '同楼层重进效果图应复用目录')
  const viewPreviewImage = page.getByTestId('render-view-preview-image')
  await viewPreviewImage.waitFor()
  const firstViewImage = await viewPreviewImage.getAttribute('src')
  assert.match(firstViewImage || '', /^blob:/, '确认视角后侧边栏显示已保存的白模视角截图')
  assert.equal(await viewPreviewImage.evaluate(image => image.decode().then(() => image.naturalWidth > 0 && image.naturalHeight > 0)), true, '视角截图可正常解码')
  assert.equal(await page.evaluate(() => {
    const figure = document.querySelector('[data-testid="render-view-preview"]')
    const modelLabel = [...document.querySelectorAll('.render-settings label')].find(label => label.textContent?.includes('生成模型'))
    return !!figure && !!modelLabel && !!(figure.compareDocumentPosition(modelLabel) & Node.DOCUMENT_POSITION_FOLLOWING)
  }), true, '视角图位于生成模型上方')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const first = store.objects.find(item => item.id === 'F1')
    const copy = JSON.parse(JSON.stringify(first))
    store.objects.push(
      { ...copy, id: 'F1-DUP', x: first.x + 1300 },
      { ...copy, id: 'F2-WIDE', w: 1400, x: first.x + 2600 },
    )
  })
  await page.waitForFunction(previous => {
    const image = document.querySelector('[data-testid="render-view-preview-image"]')
    return !!image && image.getAttribute('src') !== previous
  }, firstViewImage)
  assert.notEqual(await viewPreviewImage.getAttribute('src'), firstViewImage, '布局变化后视角图重新生成，不复用旧截图')
  const furnitureFooter = page.getByTestId('render-furniture-footer')
  await furnitureFooter.getByText('2 类 · 3 件', { exact: true }).waitFor()
  assert.equal(await furnitureFooter.locator('article').count(), 2, '同款同尺寸合并，不同尺寸单独显示')
  const groupedCard = page.getByTestId('render-furniture-card-F1')
  assert.equal(await groupedCard.getByLabel('数量 2 件', { exact: true }).innerText(), '2')
  assert.match(await groupedCard.innerText(), /1200×600 mm/)
  assert.match(await page.getByTestId('render-furniture-card-F2-WIDE').innerText(), /1400×600 mm/)
  await page.screenshot({ path: '../output/validation/e2e-render-furniture-footer.png', fullPage: true })
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.splice(2)
  })
  await furnitureFooter.getByText('1 类 · 1 件', { exact: true }).waitFor()
  assert.equal(await furnitureFooter.locator('article').count(), 1)
  const renderModel = page.getByLabel('生成模型', { exact: true })
  assert.equal(await renderModel.inputValue(), bananaModel, '默认选中第一个模型 gemini-nano-banana-3')
  assert.equal(await renderModel.locator('option:not([disabled])').first().innerText(), 'gemini-nano-banana-3')
  assert.equal(await page.getByRole('button', { name: '生成效果预览', exact: true }).isDisabled(), false)
  await renderModel.selectOption('qwen-image-3.0')
  await page.getByTestId('render-experiment-panel').waitFor()
  await page.getByRole('button', { name: '测量已保存的家具间距' }).click()
  await page.getByText('当前排版与已保存版本不同，请保存后重新测量').waitFor()
  await page.getByRole('button', { name: '测量已保存的家具间距' }).click()
  await page.getByTestId('render-current-spacing').getByText('1 个模块 · 0 对相贴模块').waitFor()
  assert.equal(submissions.length, 0, '测量净距不会提交生图')
  assert.equal(await page.getByLabel('效果图风格', { exact: true }).count(), 0)
  assert.equal(await page.getByText(/观察视角/).count(), 0)
  await page.getByLabel('效果图补充偏好').fill('灰色地毯，柔和自然光')
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await page.getByRole('alert').waitFor()
  await page.getByText('上次提交结果可能未知。', { exact: false }).waitFor()
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await page.getByRole('button', { name: '当前布局正在生成…', exact: true }).waitFor()
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].model, 'qwen-image-3.0')
  assert.equal(submissions[0].instructions, '灰色地毯，柔和自然光')
  assert.equal(submissions[0].promptMode, 'TECHNICAL_V10')
  assert.equal(submissions[0].referenceMode, 'GUIDE_PLAN_PRODUCT')
  assert.equal(submissions[0].promptExtend, true)
  assert.equal(submissions[0].seed, 1101)
  assert.equal(attemptedIds.length, 2)
  assert.equal(attemptedIds[0], attemptedIds[1], '丢失响应后复用生成请求 ID，不重复创建收费任务')
  assert.equal(await page.getByRole('button', { name: '当前布局正在生成…', exact: true }).isDisabled(), true)

  // Close/reload while pending, then edit this room before the late result arrives.
  await page.getByRole('button', { name: '返回调整视角' }).click()
  await page.getByTestId('white-model-preview').waitFor()
  saved = JSON.parse(JSON.stringify(saved)); saved.revision++; saved.objects[1].x += 200
  await page.evaluate(({ data, key }) => {
    const local = JSON.parse(localStorage.getItem(key) || '{}')
    local.canvasMode = 'design'; local.designZoneId = 'ROOM-X'
    local.objects = data.objects; local.canvasRevision = data.revision
    localStorage.setItem(key, JSON.stringify(local))
  }, { data: saved, key: storageKey })
  mode = 'SUCCEEDED'
  await page.reload({ waitUntil: 'networkidle' })
  await open()
  await page.getByAltText(zone.name + '概念效果图').waitFor()
  await openInfo()
  await page.getByText('布局与商品参考检查通过', { exact: true }).waitFor()
  await page.getByTestId('render-generation-timing').waitFor()
  assert.ok((await page.getByTestId('render-generation-timing').innerText()).includes('本次耗时'))
  await page.getByText('布局已变化，需重新生成', { exact: true }).waitFor()
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).objects.find(item => item.id === 'F1').x, storageKey), -5300)
  assert.equal(submissions.length, 1, '恢复查询不得再次提交生图')
  await openInfo()
  const downloadButton = page.getByRole('button', { name: '下载图片', exact: true })
  await downloadButton.click()
  await page.getByRole('alert').filter({ hasText: /请重新登录/ }).waitFor({ timeout: 5000 })
  await context.addCookies([{ name: 'RSDP_SESSION', value: 'mock', url: baseUrl, httpOnly: true, sameSite: 'Lax' }])
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
  assert.match(download.suggestedFilename(), /概念效果图.*\.png$/)
  assert.deepEqual(await readFile(await download.path()), picture)
  assert.equal(submissions.length, 1, '下载不重新提交生图')
  await page.getByText('查看图2 · 平面布局', { exact: true }).click()
  await page.getByAltText('平面布局参考').waitFor()

  failedSubmission = true

  await renderModel.selectOption('qwen-image-3.0')
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await page.getByText('生图鉴权失败，请核对模型调用权限', { exact: true }).waitFor()
  assert.equal(submissions[1].view, 'AUTO')
  failedSubmission = false; mode = 'ERROR'
  await page.getByRole('button', { name: '按当前布局重试生成', exact: true }).click()
  await page.getByText('暂时无法查询，请稍后重试', { exact: false }).waitFor()
  assert.equal(submissions.length, 3)
  mode = 'SUCCEEDED'
  await page.getByRole('button', { name: '重新查询任务', exact: true }).click()
  await page.getByAltText(zone.name + '概念效果图').waitFor()
  await openInfo()
  await page.getByText('布局与商品参考检查通过', { exact: true }).waitFor()
  await page.getByTestId('render-generation-timing').waitFor()
  assert.ok((await page.getByTestId('render-generation-timing').innerText()).includes('本次耗时'))
  await page.getByText('对应当前布局', { exact: true }).waitFor()
  assert.equal(submissions.length, 3, '查询失败后的重试不得创建新任务')
  assert.ok(polls >= 3)
  await page.getByRole('button', { name: '返回调整视角' }).click()
  await page.getByTestId('white-model-preview').waitFor()
  boundProduct = true
  await page.evaluate(() => {
    const store=document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objectUpdate(() => {
      const item=store.objects.find(item=>item.id==='F1')
      item.productId='SKU-SELECTED'
      item.productSelection={product:{id:'SKU-SELECTED',name:'所选红色桌',widthMm:1180,depthMm:590,imageUrl:'/uploads/images/product.png'},rotationDeg:0}
    })
  })
  await open()
  await renderModel.selectOption('qwen-image-3.0')
  await furnitureFooter.getByText('目录新名称', { exact: true }).waitFor()
  await furnitureFooter.getByText('¥14,800', { exact: true }).waitFor()
  await page.getByLabel('生图实验组', { exact: true }).selectOption('E')
  await page.getByRole('button',{name:'生成效果预览',exact:true}).click()
  await openInfo()
  await page.getByTestId('render-product-images-used').waitFor()
  assert.ok((await page.getByTestId('render-product-images-used').innerText()).includes('1 张图片'))
  await page.getByText('查看实际参与生图的图1 · 无编号45°空间参考',{exact:true}).click()
  await page.getByAltText('实际参与生图的无编号空间立体参考').waitFor()
  await page.getByText('查看本次生成参考的空间与间距',{exact:true}).click()
  assert.ok((await page.getByTestId('render-layout-context').innerText()).includes('6000 × 4000 mm'))
  assert.ok((await page.getByTestId('render-layout-context').innerText()).includes('左 500 mm'))
  assert.equal(submissions.at(-1).expectedSnapshot.furniture[0].productId,'SKU-SELECTED')
  assert.equal(submissions.at(-1).promptMode, 'TECHNICAL_V10')
  assert.equal(submissions.at(-1).promptExtend, true)
  assert.equal(jobs[0].generationExperiment.sampleGroup, 'E')
  assert.ok((await page.getByTestId('render-generation-timing').innerText()).includes('Direct改写包含在本次任务耗时中'))
  await page.getByText('查看本次 F/P 商品映射与地面坐标',{exact:true}).click()
  assert.ok((await page.getByTestId('render-fp-bindings').innerText()).includes('F1 → P1'))
  await page.getByTestId('render-product-agent').waitFor()
  assert.ok((await page.getByTestId('render-product-agent').innerText()).includes('本次使用了商品理解智能体'))
  await page.getByText('查看商品理解与选图结果',{exact:true}).click()
  assert.ok((await page.getByTestId('render-product-agent-details').innerText()).includes('实际使用 1 张'))
  assert.ok((await page.getByTestId('render-product-agent-details').innerText()).includes('保持单侧柜体'))
  assert.ok((await page.getByTestId('render-product-agent-details').innerText()).includes('单品参考'))
  await page.getByText('查看生成时使用的商品参考板',{exact:true}).click()
  await page.getByAltText('生成时所选商品外观参考板').waitFor()
  assert.equal(jobs[0].productReferences.version, 'selected-products-multiview-v10-clean-spatial-observer')
  await page.getByTestId('render-plan-guide').click()
  await page.getByAltText('平面布局参考').waitFor()
  await page.getByTestId('render-binding-guide').click()
  await page.getByAltText('仅供商品审核和人工追溯的带F编号空间参考').waitFor()
  await page.getByTestId('render-layout-semantics').click()
  assert.ok((await page.getByTestId('render-layout-semantics').innerText()).includes('排列连线'))
  assert.equal(await page.getByTestId('render-geometry-audit').count(), 0)
  assert.match(await page.getByTestId('render-quality-audit').innerText(), /实际位置和间距请对照平面图/)
  assert.equal(jobs[0].productReferences.sheetUrls.length, 1)
  assert.ok(jobs[0].layoutGuideUrl)
  jobs[0].productImagesUsed = false; jobs[0].productReferences = undefined
  await page.getByRole('button',{name:'刷新记录',exact:true}).click()
  await openInfo()
  await page.getByText('此任务未使用所选商品图片，请重新生成以参考商品外观。',{exact:true}).waitFor()

  await renderModel.selectOption('MiniMax-H3-Image')
  assert.equal(await page.getByTestId('render-experiment-panel').count(), 0)
  assert.doesNotMatch(await page.getByTestId('render-preview').locator('header').innerText(), /MiniMax-H3-Image|二维图片/)
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await openInfo()
  await page.getByText('AI 生成 · 概念预览 · MiniMax-H3-Image', { exact: true }).waitFor()
  assert.equal(submissions.at(-1).model, 'MiniMax-H3-Image')
  assert.equal(submissions.at(-1).seed, undefined)
  const capture = submissions.at(-1).sceneReference
  assert.ok(capture?.png.startsWith('data:image/png;base64,'), 'MiniMax receives the exported Three.js PNG')
  const captureBytes = Buffer.from(capture.png.split(',')[1], 'base64')
  assert.deepEqual([captureBytes.readUInt32BE(16), captureBytes.readUInt32BE(20)], [1536, 1024])
  assert.ok(capture.frame.scale > 0)
  await page.getByText('查看图1 · 固定机位 Three.js 白模', { exact: true }).waitFor()
  await page.getByTestId('render-plan-guide').getByText('查看图2 · 平面实例图',{exact:true}).waitFor()
  await page.locator('.render-history-item').filter({ hasText: 'qwen-image-3.0' }).first().click()
  await openInfo()
  await page.getByText(`AI 生成 · 概念预览 · ${modelOptions[0].label}`, { exact: true }).waitFor()
  assert.equal(await renderModel.inputValue(), 'MiniMax-H3-Image')

  await renderModel.selectOption({ label: 'gemini-nano-banana-3' })
  assert.equal(await page.getByTestId('render-experiment-panel').count(), 0)
  mode = 'DOWNLOAD_PENDING'
  await page.getByRole('button', { name: '生成效果预览', exact: true }).click()
  await page.getByText('效果图已生成，正在等待下载，请稍候', { exact: true }).waitFor()
  const beforeDownload = submissions.length
  assert.ok(await page.getByRole('button', { name: '正在获取已生成的图片…' }).isDisabled())
  assert.equal(await page.getByRole('button', { name: '按当前布局重试生成' }).count(), 0)
  mode = 'DOWNLOADING'
  await page.getByText('效果图已生成，正在下载并保存，请稍候', { exact: true }).waitFor()
  mode = 'SUCCEEDED'
  await openInfo()
  await page.getByText('AI 生成 · 概念预览 · gemini-nano-banana-3', { exact: true }).waitFor()
  assert.equal(submissions.length, beforeDownload)
  assert.equal(submissions.at(-1).model, bananaModel)
  assert.ok(submissions.at(-1).sceneReference?.png.startsWith('data:image/png;base64,'))
  assert.equal(submissions.at(-1).seed, undefined)
  const standardCapture = submissions.at(-1).sceneReference
  const renderMethod = page.getByLabel('出图方式')
  assert.equal(await renderMethod.locator('option:checked').innerText(), '标准多图')
  await renderMethod.selectOption({ label: '单图软装预览（试验）' })
  await page.getByLabel('装修风格').selectOption('oak')
  await page.getByRole('checkbox', { name: '绿植' }).check()
  await page.getByRole('checkbox', { name: '墙饰' }).check()
  await page.getByRole('checkbox', { name: '线性灯' }).check()
  const beforeDecor = submissions.length
  let releaseCanvas
  canvasGate = new Promise(resolve => { releaseCanvas = resolve })
  const saveStarted = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/canvas'))
  const clickedAt = Date.now()
  await page.getByRole('button', { name: '生成软装预览', exact: true }).click()
  await page.locator('.render-wait strong').filter({ hasText: '生成中，请稍后' }).waitFor({ timeout: 1500 })
  console.log('Decor feedback with blocked save (ms):', Date.now() - clickedAt)
  await saveStarted
  assert.equal(submissions.length, beforeDecor)
  await page.getByRole('button', { name: '返回调整视角' }).click()
  await page.getByTestId('white-model-preview').waitFor()
  await open()
  await page.getByText('正在准备空间和装修底图…').waitFor()
  assert.ok(await page.getByRole('button', { name: '生成中，请稍后' }).isDisabled())
  await new Promise(resolve => setTimeout(resolve, Math.max(0, 10000 - (Date.now() - clickedAt))))
  releaseCanvas()
  canvasGate = undefined
  await page.getByText('正在准备装修底图并构建提示词…').waitFor()
  assert.equal(submissions.length, beforeDecor + 1)
  await openInfo()
  await page.getByText('AI 生成 · 软装概念图 · gemini-nano-banana-3', { exact: true }).waitFor()
  const decorated = submissions.at(-1)
  assert.deepEqual(decorated.decoration, { theme: 'oak', plant: true, wallAccent: true, linearLights: true })
  assert.deepEqual(decorated.sceneReference.frame, standardCapture.frame, '两种方式共用固定机位')
  assert.notEqual(decorated.sceneReference.png, standardCapture.png, '软装进入实际 WebGL 底图')
  await page.getByText('查看本次装修底图', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('render-plan-guide').count(), 0)
  assert.equal(await page.getByTestId('render-product-images-used').count(), 0)

  jobs[0].status = 'FAILED'
  jobs[0].failureStage = 'DOWNLOAD'
  jobs[0].errorMessage = '请先核对平台记录，重新生成可能产生额外费用。'
  await page.getByRole('button', { name: '刷新记录', exact: true }).click()
  await page.getByText('效果图已生成，但未能保存', { exact: true }).waitFor()
  const beforeConfirm = submissions.length
  const confirmation = page.waitForEvent('dialog', { timeout: 5000 }).then(async dialog => {
    assert.match(dialog.message(), /原任务可能已计费/)
    await dialog.dismiss()
  })
  await page.getByRole('button', { name: '按当前布局重试生成', exact: true }).click()
  await confirmation
  assert.equal(submissions.length, beforeConfirm)
  delete jobs[0].failureStage
  jobs[0].errorMessage = 'gemini 生图额度不足，请检查平台余额'
  await page.getByRole('button', { name: '刷新记录', exact: true }).click()
  await page.getByAltText('本次已保存的装修底图').waitFor()
  await page.getByRole('button', { name: '改用 MiniMax-H3-Image 生成', exact: true }).click()
  await openInfo()
  await page.getByText('AI 生成 · 软装概念图 · MiniMax-H3-Image', { exact: true }).waitFor()
  const alternate = submissions.at(-1)
  assert.equal(alternate.model, 'MiniMax-H3-Image')
  assert.deepEqual(alternate.decoration, decorated.decoration)
  assert.deepEqual(alternate.sceneReference.frame, standardCapture.frame)
  const cameraViewKey = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return `rsdp-office:product-canvas-camera-view:${encodeURIComponent(store.workspaceId || 'default')}:${encodeURIComponent(store.designZoneId || '')}`
  })
  await page.evaluate(key => {
    localStorage.setItem(key, JSON.stringify({ position: [-12000, 18000, 16000], target: [-3000, 600, 2000], savedAt: new Date().toISOString() }))
  }, cameraViewKey)
  await openInfo()
  await page.getByRole('button', { name: '切换到装修底图＋已选商品', exact: true }).click()
  assert.equal(await renderMethod.inputValue(), 'decor-products')
  const beforeLostDecor = submissions.length
  loseFirstResponse = true
  await page.getByRole('button', { name: '生成软装预览', exact: true }).click()
  await page.getByText(/上次提交结果可能未知/).waitFor()
  await page.getByRole('button', { name: '生成软装预览', exact: true }).click()
  await page.getByText('正在收集商品参考图并构建提示词…').waitFor()
  assert.equal(attemptedIds.at(-2), attemptedIds.at(-1))
  assert.equal(submissions.length, beforeLostDecor + 1)
  assert.deepEqual(submissions.at(-1).expectedDecorationRegions, [])
  await openInfo()
  await page.getByTestId('render-product-images-used').waitFor()
  const withProducts = submissions.at(-1)
  assert.equal(withProducts.model, 'MiniMax-H3-Image')
  assert.equal(withProducts.sceneReference.instanceProjections, undefined)
  assert.equal(withProducts.referenceMode, 'GUIDE_PRODUCT')
  assert.deepEqual(withProducts.decoration, decorated.decoration)
  assert.ok(withProducts.sceneReference?.png.startsWith('data:image/png;base64,'))
  assert.notEqual(withProducts.sceneReference.png, standardCapture.png, '图1 使用已保存 3D 机位而非固定 45° 底图')
  assert.deepEqual(withProducts.sceneReference.frame, standardCapture.frame)
  assert.ok(Array.isArray(withProducts.sceneReference.labelPoints) && withProducts.sceneReference.labelPoints.length === 1)
  assert.equal(withProducts.sceneReference.labelPoints[0].furnitureId, 'F1')
  assert.ok(Number.isFinite(withProducts.sceneReference.labelPoints[0].x) && Number.isFinite(withProducts.sceneReference.labelPoints[0].y))
  await openInfo()
  await page.getByRole('link', { name: '查看实际提交的装修底图' }).waitFor()
  await page.getByText('查看图2 · 同机位家具编号图', { exact: true }).waitFor()
  await page.getByText('查看平面核对图', { exact: true }).waitFor()

  await page.getByRole('button', { name: '刷新记录', exact: true }).click()
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent === '生成软装预览')
    return button && !button.disabled
  })
  await page.evaluate(key => localStorage.removeItem(key), cameraViewKey)
  await openInfo()
  await renderModel.selectOption(bananaModel)
  await page.getByRole('button', { name: '生成软装预览', exact: true }).click()
  await page.getByText('当前空间未保存 3D 视角，本次图1已回退使用默认 3D 机位生成。', { exact: true }).waitFor()
  const fallbackCapture = submissions.at(-1)
  assert.equal(fallbackCapture.model, bananaModel)
  await openInfo()
  await page.getByText('查看图4 · 平面核对图', { exact: true }).click()
  await page.getByTestId('render-plan-guide').getByText(/办公桌坐人侧/).waitFor()
  assert.equal(fallbackCapture.referenceMode, 'GUIDE_PRODUCT')
  assert.ok(Array.isArray(fallbackCapture.sceneReference?.labelPoints) && fallbackCapture.sceneReference.labelPoints.length === 1)
  assert.notEqual(fallbackCapture.sceneReference.png, withProducts.sceneReference.png, '无保存视角时回退默认机位')
  const [projection] = fallbackCapture.sceneReference.instanceProjections
  assert.equal(projection.furnitureId, 'F1')
  assert.equal(projection.visibility, 'VISIBLE')
  assert.ok(projection.bbox1000.every(value => Number.isInteger(value) && value >= 0 && value <= 1000))
  assert.ok(projection.bbox1000[0] < projection.bbox1000[2] && projection.bbox1000[1] < projection.bbox1000[3])
  const canvas = page.getByTestId('render-product-canvas')
  await canvas.getByText('正在定位商品…').waitFor()
  assert.equal(await canvas.locator('rect').count(), 0)
  await canvas.getByText('已定位 1/1 件商品').waitFor()
  const marker = canvas.locator('.marker[data-instance="F1"]')
  const card = canvas.locator('.price-card[data-product="F1"]')
  const panel = canvas.getByTestId('render-product-panel')
  const hotspot = canvas.locator('rect[data-instance="F1"]')
  const outside = page.locator('#render-preview-title')
  const toolbar = canvas.locator('.tools')
  const relocate = toolbar.getByRole('button', { name: '重新定位', exact: true })
  const hideInfo = toolbar.getByRole('button', { name: '不显示家具信息', exact: true })
  const showInfo = toolbar.getByRole('button', { name: '显示家具信息', exact: true })
  await marker.waitFor()
  assert.equal(await marker.evaluate(element => getComputedStyle(element).borderRadius), '50%')
  assert.equal(await hotspot.count(), 0)
  await card.getByText('所选红色桌').waitFor()
  await card.getByText('¥14,800').waitFor()
  const refocus = () => page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  const beforeRefresh = catalogReads.length
  const pendingRefresh = page.waitForRequest(selectedUrl)
  catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  catalogPrice = 15200
  try {
    await refocus()
    await pendingRefresh
    await refocus()
    await page.waitForTimeout(180)
    assert.deepEqual(catalogReads.slice(beforeRefresh), ['selected'])
    assert.match(await card.innerText(), /¥14,800/)
    assert.match(await groupedCard.innerText(), /¥14,800/)
  } finally {
    releaseCatalog()
    catalogGate = undefined
  }
  await card.getByText('¥15,200').waitFor()
  await groupedCard.getByText('¥15,200').waitFor()
  const beforeSignal = catalogReads.length
  catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  catalogPrice = 16100
  const pendingChange = page.waitForRequest(selectedUrl)
  await refocus()
  await pendingChange
  await page.evaluate(() => window.priceSource.dispatchEvent(new Event('price-changed')))
  await page.waitForTimeout(180)
  catalogPrice = 16300
  catalogGate = undefined
  releaseCatalog()
  await card.getByText('¥16,300').waitFor()
  await groupedCard.getByText('¥16,300').waitFor()
  assert.deepEqual(catalogReads.slice(beforeSignal), ['selected', 'selected'], '核价中收到变价信号，完成后补查一次')
  catalogFailure = true
  await refocus()
  await card.getByText('待报价').waitFor()
  await groupedCard.getByText('待报价').waitFor()
  catalogFailure = false
  catalogPrice = 14800
  await page.getByRole('button', { name: '重新核价' }).click()
  await card.getByText('¥14,800').waitFor()
  await groupedCard.getByText('¥14,800').waitFor()
  assert.equal(await card.evaluate(element => getComputedStyle(element).borderRadius), '8px')
  assert.equal(await hotspot.count(), 0)
  assert.ok((await card.boundingBox()).x > (await marker.boundingBox()).x + 14)
  const setAuditView = enabled => page.evaluate(value => {
    document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('workspace').currentProject.auditView = value
  }, enabled)
  await setAuditView(true)
  await page.getByText('只读成员可查看生成记录。').waitFor()
  await card.getByText('待报价').waitFor()
  await groupedCard.getByText('待报价').waitFor()
  assert.equal(await relocate.count(), 0)
  await setAuditView(false)
  await page.getByText('只读成员可查看生成记录。').waitFor({ state: 'hidden' })
  await card.getByText('¥14,800').waitFor()
  await marker.hover()
  await hotspot.waitFor()
  assert.equal(await groupedCard.getAttribute('data-selected'), null, '悬停定位原点不选中底部家具卡片')
  assert.equal(await panel.count(), 0)
  assert.deepEqual(await hotspot.evaluate(element => {
    const style = getComputedStyle(element)
    return [style.stroke, style.strokeDasharray, style.strokeWidth]
  }), ['rgb(124, 58, 237)', '6px, 4px', '2px'])
  const checkPlacement = async () => {
    const [photo, box, point] = await canvas.evaluate(element => ['.layer img', 'rect', '.marker'].map(selector => element.querySelector(selector).getBoundingClientRect().toJSON()))
    assert.ok(Math.abs(photo.width / photo.height - 1.5) < .01, JSON.stringify(photo))
    assert.ok(Math.abs(box.x - photo.x - photo.width * .21) < 1 && Math.abs(box.y - photo.y - photo.height * .3) < 1, JSON.stringify({ photo, box }))
    assert.ok(Math.abs(box.width - photo.width * .38) < 1 && Math.abs(box.height - photo.height * .38) < 1, JSON.stringify({ photo, box }))
    assert.ok(Math.abs(point.x + point.width / 2 - box.x - box.width / 2) < 1 && Math.abs(point.y + point.height / 2 - box.y - box.height / 2) < 1)
    assert.equal(await marker.evaluate(element => element.offsetWidth), 14)
  }
  await checkPlacement()
  await marker.click({ button: 'right' })
  await panel.getByText('所选红色桌').waitFor()
  await panel.getByRole('img', { name: '所选红色桌' }).waitFor()
  await panel.getByText('1180 mm').waitFor()
  const snapshotInfo = await panel.innerText()
  const background = canvas.locator('.viewport')
  await background.click({ position: { x: 15, y: 15 } })
  assert.equal(await panel.count(), 0)
  assert.equal(await hotspot.count(), 0)
  await card.hover()
  await hotspot.waitFor()
  await card.click({ button: 'right' })
  assert.equal(await panel.innerText(), snapshotInfo)
  await panel.getByLabel('关闭商品面板').click()
  assert.equal(await hotspot.count(), 0)
  const initialCard = await card.boundingBox()
  await canvas.getByLabel('放大效果图').click()
  await marker.hover()
  await checkPlacement()
  assert.equal((await card.boundingBox()).width, initialCard.width)
  await marker.click()
  assert.equal(await groupedCard.getAttribute('data-selected'), 'true', '点击定位原点同步选中底部家具卡片')
  assert.equal(await groupedCard.evaluate(element => getComputedStyle(element).borderColor), 'rgb(124, 58, 237)')
  await page.screenshot({ path: '../output/validation/e2e-render-furniture-selection.png', fullPage: true })
  await marker.click()
  assert.equal(await groupedCard.getAttribute('data-selected'), 'true', '重复点击保持底部家具卡片选中')
  await background.click({ position: { x: 15, y: 15 } })
  assert.equal(await groupedCard.getAttribute('data-selected'), 'true', '点击画布内空白保持底部家具卡片选中')
  assert.equal(await hotspot.count(), 1)
  assert.equal(await panel.count(), 0)
  await hideInfo.click()
  assert.equal(await card.count(), 0)
  assert.equal(await hotspot.count(), 1)
  await marker.click({ button: 'right' })
  assert.equal(await panel.innerText(), snapshotInfo)
  await panel.getByLabel('关闭商品面板').click()
  await showInfo.click()
  await card.getByText('¥14,800').waitFor()
  await outside.click()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await groupedCard.getAttribute('data-selected'), null, '点击画布外同步取消底部家具卡片选中')
  await marker.press('Shift+F10')
  assert.equal(await panel.innerText(), snapshotInfo)
  await panel.getByLabel('关闭商品面板').click()
  await marker.hover()
  const start = await hotspot.boundingBox()
  const cardStart = await card.boundingBox()
  const point = await marker.boundingBox()
  await page.mouse.move(point.x + 7, point.y + 7)
  await page.mouse.down()
  await page.mouse.move(point.x + 62, point.y + 27, { steps: 5 })
  await page.mouse.up()
  await background.hover({ position: { x: 15, y: 15 } })
  assert.equal(await hotspot.count(), 0, '从圆点拖动画布不应锁定定位框')
  await card.hover()
  assert.ok(Math.abs((await card.boundingBox()).x - cardStart.x - 55) < 1)
  assert.ok(Math.abs((await hotspot.boundingBox()).x - start.x - 55) < 1)
  assert.equal(await panel.count(), 0)
  await checkPlacement()
  await card.click()
  await background.hover({ position: { x: 15, y: 15 } })
  assert.equal(await hotspot.count(), 1)
  const locatedToggle = canvas.getByRole('checkbox', { name: '已定位' })
  await locatedToggle.uncheck()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await marker.count(), 0)
  assert.equal(await card.count(), 0)
  await canvas.getByRole('button', { name: '查看商品清单' }).click()
  await panel.getByText('所选红色桌').click()
  await panel.getByText('1180 mm').waitFor()
  await panel.getByText('未记录').waitFor()
  assert.equal(await panel.innerText(), snapshotInfo)
  await panel.getByLabel('关闭商品面板').click()
  await locatedToggle.check()
  assert.equal(await hotspot.count(), 1, '重新显示已定位后保持选中')
  await canvas.getByRole('button', { name: '适应画布' }).click()
  await card.hover()
  await checkPlacement()

  const noLocation = structuredClone(jobs[0])
  noLocation.previewId = 'RPRE-NO-LOCATION'
  noLocation.createdAt = '2024-01-01T00:00:00Z'
  noLocation.stale = true
  noLocation.qualityAudit = { status: 'UNAVAILABLE', failureCode: 'TIMEOUT' }
  noLocation.canRetryQualityAudit = true
  noLocation.productReferences.items[0].name = '历史快照商品'
  const noBoxes = noLocation.productReferences.productHotspots
  Object.assign(noBoxes, { status: 'UNAVAILABLE', locatedCount: 0 })
  Object.assign(noBoxes.items[0], { status: 'UNLOCATED', source: undefined, resultBbox1000: undefined, projectedBbox1000: projection.bbox1000 })
  jobs.push(noLocation)
  await page.getByRole('button', { name: '刷新记录', exact: true }).click()
  await marker.waitFor()
  await page.locator('.render-history-item').last().click()
  await canvas.getByText(/已定位 0\/1 件商品/).waitFor()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await marker.count(), 0)
  assert.equal(await card.count(), 0)
  await canvas.getByRole('button', { name: '查看商品清单' }).click()
  await panel.getByText('历史快照商品').click()
  await panel.getByText(/未可靠定位/).waitFor()
  const generatedBeforeAudit = submissions.length
  const locationBeforeAudit = locationAttempts
  const confirmQuality = page.waitForEvent('dialog', { timeout: 5000 }).then(async dialog => {
    assert.match(dialog.message(), /已保存的效果图.*一次视觉审核费用/)
    await dialog.accept()
  })
  await page.getByTestId('retry-render-quality-audit').click()
  await confirmQuality
  await page.getByText('正在核对布局与商品…', { exact: true }).waitFor()
  await canvas.getByText(/已定位 0\/1 件商品/).waitFor()
  await openInfo()
  await page.getByTestId('render-model-routes').getByText(/质量审核.*qwen3-vl-max.*dashscope.aliyuncs.com/).waitFor()
  assert.equal(qualityAttempts, 1)
  assert.equal(submissions.length, generatedBeforeAudit)
  assert.equal(locationAttempts, locationBeforeAudit)
  await page.locator('.render-history-item').first().click()
  await marker.waitFor()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await panel.count(), 0)
  await marker.hover()
  await checkPlacement()

  const retryLocation = async () => {
    const attemptsBefore = attemptedIds.length
    const confirmLocation = page.waitForEvent('dialog', { timeout: 5000 }).then(async dialog => {
      assert.match(dialog.message(), /可能产生费用.*最多两次局部识别/)
      await dialog.accept()
    })
    assert.equal(await page.getByRole('button', { name: /重新定位/ }).count(), 1)
    await relocate.click()
    await confirmLocation
    const waiting = toolbar.getByRole('button', { name: '定位进行中…' })
    await waiting.waitFor()
    assert.ok(await waiting.isDisabled())
    await marker.waitFor()
    assert.equal(attemptedIds.length, attemptsBefore, '重新定位历史成图不提交生图')
  }
  await retryLocation()
  const candidate = canvas.locator('.marker.candidate')
  const candidateCard = canvas.locator('.price-card[data-product="F2"]')
  await candidate.waitFor()
  await candidateCard.getByText('待报价').waitFor()
  assert.equal(await hotspot.count(), 0)
  assert.deepEqual(await toolbar.locator('label,button').allTextContents().then(labels => labels.slice(-3)), ['待核对', '重新定位', '不显示家具信息'])
  await groupedCard.click()
  assert.equal(await groupedCard.getAttribute('data-selected'), 'true', '点击底部卡片选中对应家具')
  assert.equal(await hotspot.count(), 1, '底部卡片选中后高亮对应家具定位框')
  assert.equal(await candidate.count(), 0, '选中卡片后其他家具不显示定位原点')
  assert.equal(await candidateCard.count(), 0, '选中卡片后其他家具不显示产品信息')
  assert.equal(await canvas.locator('.price-card').count(), 1)
  await groupedCard.click()
  assert.equal(await groupedCard.getAttribute('data-selected'), null, '再次点击已选卡片取消选中')
  await candidate.waitFor()
  await candidateCard.waitFor()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await canvas.locator('.marker').count(), 2)
  assert.equal(await canvas.locator('.price-card').count(), 2)
  await marker.click()
  assert.equal(await hotspot.count(), 1)
  assert.equal(await candidate.count(), 0, '选中家具后其他家具不显示定位原点')
  assert.equal(await candidateCard.count(), 0, '选中家具后其他家具不显示产品信息')
  await outside.click()
  await candidate.waitFor()
  await candidateCard.hover()
  assert.equal(await hotspot.count(), 0)
  assert.equal(await canvas.locator('rect[data-instance="F2"]').count(), 1)
  await candidateCard.click()
  assert.equal(await marker.count(), 0)
  assert.equal(await hotspot.count(), 0)
  assert.equal(await canvas.locator('rect[data-instance="F2"]').count(), 1)
  await hideInfo.click()
  assert.equal(await canvas.locator('.price-card').count(), 0)
  assert.equal(await canvas.locator('.marker').count(), 1)
  await outside.click()
  await marker.waitFor()
  await marker.click()
  await outside.hover()
  assert.equal(await hotspot.count(), 1)
  await outside.click()
  assert.equal(await hotspot.count(), 0)
  await showInfo.click()
  assert.equal(await canvas.locator('.price-card').count(), 2)
  await canvas.getByText(/待核对 1 件/).waitFor()
  const candidateToggle = canvas.getByRole('checkbox', { name: '待核对' })
  await candidateToggle.uncheck()
  assert.equal(await candidate.count(), 0)
  assert.equal(await candidateCard.count(), 0)
  await candidateToggle.check()
  await locatedToggle.uncheck()
  assert.equal(await marker.count(), 0)
  assert.equal(await card.count(), 0)
  await candidateCard.hover()
  await canvas.locator('rect[data-instance="F2"]').waitFor()
  await locatedToggle.check()
  await marker.hover()
  assert.equal(await canvas.locator('rect').count(), 1)
  assert.equal(await hotspot.count(), 1)
  await candidate.click({ button: 'right' })
  await panel.getByText('历史茶几').waitFor()
  await panel.getByText('位置或实例对应关系待核对').waitFor()
  assert.equal(await canvas.locator('.price-card').count(), 2)
  await background.click({ position: { x: 15, y: 15 } })
  assert.equal(await canvas.locator('rect').count(), 0)
  assert.equal(await panel.count(), 0)
  assert.equal(await canvas.locator('.price-card').count(), 2)
  await canvas.getByRole('button', { name: '查看商品清单' }).click()
  await panel.getByText('历史茶几').click()
  await panel.getByText('位置或实例对应关系待核对').waitFor()
  await panel.getByText('查看全部商品').click()
  await panel.locator('.list-row').filter({ hasText: 'F1' }).click()
  await panel.getByText(/已定位.*商品外观审核：未通过/).waitFor()
  await panel.getByText('查看全部商品').click()
  await panel.getByText(/重复框冲突/).waitFor()
  await panel.getByLabel('关闭商品面板').click()
  await canvas.getByText('查看定位详情').click()
  await canvas.getByText(/整图返回 3 个框.*有效 2 个.*新增 1 件/).waitFor()
  await canvas.getByText('补查 2：商品定位请求受限，请稍后重试').waitFor()
  await candidateCard.click({ button: 'right' })
  await panel.getByText('历史茶几').waitFor()
  await canvas.getByLabel('定位版本').selectOption({ label: '上次定位' })
  await canvas.getByText(/旧版本未记录/).waitFor()
  assert.equal(await candidate.count(), 0)
  assert.equal(await candidateCard.count(), 0)
  assert.equal(await card.count(), 1)
  assert.equal(await panel.count(), 0)
  assert.equal(await canvas.locator('rect').count(), 0)
  await canvas.getByLabel('定位版本').selectOption({ label: '本次定位' })
  await candidate.waitFor()
  await retryLocation()
  await page.getByText(/模型输出达到上限，定位结果不完整，已保留原定位结果/).waitFor()
  await candidate.waitFor()
  await retryLocation()
  await canvas.getByText(/已定位 25 件/).waitFor()
  assert.equal(await canvas.locator('.marker').count(), 25)
  assert.equal(await canvas.locator('rect').count(), 0)
  const boxes = jobs[0].productReferences.productHotspots.items.map(item => item.resultBbox1000)
  const checkDense = async () => {
    assert.equal(await canvas.locator('.price-card').count(), 25)
    const photo = await canvas.locator('.layer img').boundingBox()
    const markers = await canvas.locator('.marker').evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect()
      return { index: Number(element.dataset.instance.slice(1)) - 1, left: rect.left + rect.width / 2, top: rect.top + rect.height / 2, radius: element.offsetWidth / 2 }
    }).sort((first, second) => first.index - second.index))
    for (const { index, left, top, radius } of markers) {
      const [minX, minY, maxX, maxY] = boxes[index]
      assert.ok(left - radius >= photo.x + minX * photo.width / 1000 - 1 && left + radius <= photo.x + maxX * photo.width / 1000 + 1)
      assert.ok(top - radius >= photo.y + minY * photo.height / 1000 - 1 && top + radius <= photo.y + maxY * photo.height / 1000 + 1)
    }
    assert.ok(markers[24].radius < 7)
    assert.ok(Math.abs(markers[1].top - photo.y - photo.height * .075) < 1)
    assert.ok(Math.hypot(markers[0].left - markers[1].left, markers[0].top - markers[1].top) >= 19)
  }
  await checkDense()
  await canvas.getByLabel('缩小效果图').click()
  await checkDense()
  await canvas.getByRole('button', { name: '适应画布' }).click()
  const edge = canvas.locator('.marker[data-instance="F5"]')
  const edgeCard = await canvas.locator('[data-product="F5"]').boundingBox()
  assert.ok(edgeCard.x + edgeCard.width < (await edge.boundingBox()).x)
  await card.hover()
  await hotspot.waitFor()
  await candidateCard.hover()
  await canvas.locator('rect[data-instance="F2"]').waitFor()
  const visibleCards = await canvas.locator('.price-card').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()))
  assert.equal(visibleCards.length, 25)
  for (const [index, first] of visibleCards.entries()) {
    for (const second of visibleCards.slice(index + 1)) {
      assert.ok(first.right <= second.left || first.left >= second.right || first.bottom <= second.top || first.top >= second.bottom)
    }
  }
  assert.equal(locationAttempts, 3)

  jobs.push({ ...jobs[0], previewId: 'RPRE-FIXED-LEGACY', view: 'ISOMETRIC', style: '历史固定视角', createdAt: '2025-01-01T00:00:00Z',
    geometryAudit: {version:'geometry-audit-v1',status:'PASS',items:[{referenceId:'F1',productReferenceId:'P1',detectionId:'D1',status:'PASS',centerErrorRatio:.01,groundPolygonIou:.9,confidence:.95}]} })
  await page.getByRole('button', { name: '刷新记录', exact: true }).click()
  await page.locator('.render-history-item').filter({ hasText: '历史固定视角' }).click()
  await openInfo()
  assert.match(await page.getByTestId('render-geometry-audit').innerText(), /中心偏移 1.0%/)

  await page.locator('.render-history-item').filter({ hasText: 'qwen-image-3.0' }).first().click()
  assert.equal(await canvas.count(), 0)
  await openInfo()
  await page.getByRole('button', { name:'逐件复核',exact:true }).click()
  await page.getByTestId('render-instance-audit').getByText('桌面缺失').waitFor()
  await renderModel.selectOption('qwen-image-3.0')
  await page.getByLabel('构图方式').selectOption('preserve')
  assert.equal(await page.getByTestId('render-experiment-panel').count(),0)
  await page.getByRole('button', { name:'生成效果预览',exact:true }).click()
  await openInfo()
  await page.getByTestId('render-instance-audit').getByText('F1：只有柜体').waitFor()
  assert.equal(submissions.at(-1).preserveLayout,true)
  assert.ok(submissions.at(-1).sceneReference?.png.startsWith('data:image/png;base64,'))
  assert.equal(await page.getByTestId('render-quality-audit').getByText('布局或商品还原未通过').count(),1)
  assert.match(await page.getByRole('img', {name: zone.name+'保留排版预览'}).getAttribute('src'), /layout-safe\.png$/)
  await page.getByText('查看逐件审核有问题的原图',{exact:true}).click()
  await page.getByRole('img',{name:'逐件审核有问题的原图'}).waitFor()

  assert.deepEqual(pageErrors, [])
  await page.keyboard.press('Escape')
  await page.getByTestId('render-preview').waitFor({ state: 'detached' })
  await page.goto(baseUrl + '/canvas?mode=design&view=products&floorId=' + floorId + '&zoneId=' + zone.id, { waitUntil: 'networkidle' })
  await page.getByTestId('product-scheme').waitFor()
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const original = store.objects.find(item => item.id === 'F1')
    store.objects.push({ ...original, id: 'F2', label: '测试收纳柜', x: original.x + 400, layoutConfirmed: false, productId: '', productSelection: undefined })
  })
  const overlapAlert = page.getByTestId('canvas-furniture-overlaps')
  await overlapAlert.getByText('1 对家具占地重叠', { exact: true }).waitFor()
  await overlapAlert.getByRole('button', { name: /职员直线桌.*测试收纳柜.*定位/ }).click()
  assert.equal(await page.locator('[data-id="F1"][data-overlap-focused="true"]').count(), 1)
  assert.equal(await page.locator('[data-id="F2"][data-overlap-focused="true"]').count(), 1)
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const original = store.objects.find(item => item.id === 'F1')
    store.objects.find(item => item.id === 'F2').x = original.x + original.h
  })
  await overlapAlert.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('[data-overlap="true"]').count(), 0, '零间距贴边不显示重叠提示')
  assert.deepEqual(pageErrors, [])
  console.log('Render preview and canvas overlap mock UI passed')
} catch (error) {
  if (page) await page.screenshot({ path: '../output/validation/e2e-render-preview-failure.png', fullPage: true })
  throw error
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
