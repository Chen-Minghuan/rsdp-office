import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 产品选型专项：概念和正式生图、生成记录、只读权限与空房间白模。API 全部模拟。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = `http://localhost:${port}`
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, NITRO_PORT: String(port), NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})

const floorId = 'OFLR-ENTRY'
const projectId = 'OPRJ-ENTRY'
const product = { id: 'SKU', variantId: 'SKU', rspuId: 'RSPU', name: '胡桃木办公桌', variant: '1400×700', price: 1250, widthMm: 1400, depthMm: 700 }
const zone = {
  id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '副总办公室', zoneType: 'EXECUTIVE_OFFICE',
  reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL',
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
}
const furniture = {
  id: 'DESK', zoneId: zone.id, kind: 'furniture', x: 900, y: 700, w: 1500, h: 800, rotation: 0,
  furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '办公桌',
  productId: product.id, productSelection: { cartLineId: 'LINE', product },
}
let canvas = { projectId: floorId, revision: 5, mode: 'design', designZoneId: zone.id, objects: [zone, furniture], files: [], blank: false }
let confirmation = null
let conceptSubmitted = null
const formalRequests = []
const formalHistory = []
const auditedPreviewId = 'RPRE-AUDIT-ACTIVE'
let auditedDetailReads = 0
let canvasWrites = 0
let renderWrites = 0
let pendingSave
let role = 'DEALER'
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1536, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'TEST-USER', username: 'test', displayName: 'Alice', role },
  } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') {
      return ok([{ projectId, name: '办公总部', customerRequirements: '',
        workspaceId: 'WS-ENTRY', workspaceName: '测试工作区', auditView: role === 'ADMIN',
        collaborators: [{ userId: 'TEST-USER', permissions: ['READ'] }],
        floors: [{ projectId, floorId, name: '11F' }] }])
    }
    if (path.endsWith('/canvas')) {
      if (method === 'PUT') {
        canvasWrites++
        canvas = request.postDataJSON()
        await pendingSave
      }
      return ok(canvas)
    }
    if (path.endsWith('/cart')) return ok([])
    if (path.endsWith('/room-scheme')) return ok({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/room-scheme/slots')) return ok({ activeSlot: 'A', active: [], inactive: [] })
    if (path.endsWith('/proposal-confirmation')) return ok(confirmation)
    if (path.endsWith('/product-bundles')) return ok([])
    if (path.endsWith('/render-previews/models')) return ok({ models: ['qwen-image-3.0', 'decor-test'], options: [
      { id: 'decor-test', label: '软装测试模型', capabilities: { fixedScene: true, decoration: true, decorProducts: true } },
    ] })
    if (path.endsWith(`/render-previews/${auditedPreviewId}`)) {
      auditedDetailReads++
      return ok(formalHistory.find(job => job.previewId === auditedPreviewId))
    }
    if (path.endsWith('/render-previews')) {
      if (method === 'GET') return ok(formalHistory)
      renderWrites++
      const body = request.postDataJSON()
      assert.equal(body.expectedSnapshot.furniture[0].productId, product.id)
      if (body.confirmationId) {
        assert.equal(body.confirmationId, 'PROP-ENTRY')
        formalRequests.push(body)
        const job = { ...body, previewId: 'RPRE-FORMAL-' + formalRequests.length, purpose: 'CONFIRMED_SCHEME', stale: false,
          snapshot: body.expectedSnapshot, status: 'FAILED', errorMessage: '测试供应商响应', createdAt: new Date().toISOString() }
        formalHistory.unshift(job)
        return ok(job)
      }
      assert.equal(body.confirmationId, undefined, '概念预览请求不能携带确认 ID')
      conceptSubmitted = body
      return ok({ ...body, previewId: 'RPRE-CONCEPT', purpose: 'CONCEPT_PREVIEW', stale: false,
        snapshot: body.expectedSnapshot, status: 'FAILED', errorMessage: '测试供应商响应', createdAt: new Date().toISOString() })
    }
    return ok([])
  })

  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const schemeUrl = baseUrl + '/canvas?mode=design&view=products&zoneId=ROOM&renderExperiment=1&floorId=' + floorId
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  const output = page.locator('.scheme-output')

  assert.equal(await page.getByRole('button', { name: /^(3D 白模|AI 效果图)$/ }).count(), 0)
  const enterModel = async () => {
    await page.getByRole('link', { name: '产品画布', exact: true }).click()
    await page.locator('[data-testid="white-model-preview"][data-ready="true"]').waitFor()
  }
  const returnToScheme = async () => {
    await page.getByRole('button', { name: '返回空间编辑', exact: true }).click()
    await output.waitFor()
    const query = new URL(page.url()).searchParams
    assert.equal(query.get('floorId'), floorId)
    assert.equal(query.get('zoneId'), zone.id)
    assert.equal(query.get('renderExperiment'), '1')
    assert.equal(query.has('render'), false)
  }
  await enterModel()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (!key.startsWith('rsdp-office:product-canvas-camera-view:')) return original.call(this, key, value)
      Storage.prototype.setItem = original
      throw new DOMException('Storage unavailable', 'QuotaExceededError')
    }
  })
  await page.getByTestId('white-model-confirm-view').click()
  await page.getByTestId('white-model-notice').filter({ hasText: '无法保存当前视角' }).waitFor()
  assert.equal(new URL(page.url()).searchParams.has('render'), false)
  assert.equal(renderWrites, 0)
  await page.getByTestId('white-model-confirm-view').click()
  const concept = page.getByRole('region', { name: '单空间效果预览' })
  await concept.waitFor()
  await concept.getByLabel('生成模型').selectOption('qwen-image-3.0')
  const conceptGenerate = concept.getByRole('button', { name: '生成效果预览', exact: true })
  assert.equal(await conceptGenerate.isDisabled(), false, '方案确认前概念预览应可生成')
  await conceptGenerate.click()
  await concept.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.ok(conceptSubmitted, '方案确认前应提交概念预览请求')
  assert.equal(conceptSubmitted.confirmationId, undefined, '概念预览请求不能携带确认 ID')
  await concept.getByRole('button', { name: '返回调整视角' }).click()
  await concept.waitFor({ state: 'hidden' })

  // 2. 方案确认后：生成方案效果图仍走正式方案，携带当前确认 ID
  confirmation = { confirmationId: 'PROP-ENTRY', canvasRevision: canvas.revision, confirmedAt: new Date().toISOString(), current: true }
  await page.goto(schemeUrl)
  await page.getByTestId('product-scheme').waitFor()
  await output.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  const formal = page.getByRole('region', { name: '方案效果图' })
  await formal.waitFor()
  assert.equal(new URL(page.url()).searchParams.get('render'), 'formal')
  await page.reload()
  await formal.getByLabel('生成模型').selectOption('qwen-image-3.0')
  await formal.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  await formal.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.equal(formalRequests.at(-1)?.confirmationId, 'PROP-ENTRY', '正式方案请求必须携带当前确认 ID')
  await formal.getByLabel('生成模型').selectOption('decor-test')
  await formal.getByLabel('出图方式').selectOption('decor-products')
  let releaseSave
  pendingSave = new Promise(resolve => { releaseSave = resolve })
  const started = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/canvas'))
  const posted = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/render-previews'))
  await formal.getByRole('button', { name: '生成软装预览' }).click()
  await formal.locator('.render-wait strong').filter({ hasText: '生成中，请稍后' }).waitFor()
  await started
  await returnToScheme()
  await page.evaluate(() => {
    const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
    stores.get('workspace').currentFloorId = 'OFLR-OTHER'
    stores.get('office').workspaceId = 'OFLR-OTHER'
  })
  releaseSave()
  pendingSave = undefined
  const decorRequest = await posted
  assert.ok(decorRequest.url().endsWith(`/projects/${floorId}/render-previews`))
  assert.equal(decorRequest.postDataJSON().confirmationId, 'PROP-ENTRY')
  assert.ok(decorRequest.postDataJSON().sceneReference.png.startsWith('data:image/png;base64,'))
  await decorRequest.response()
  await page.goto(schemeUrl)
  await output.waitFor()

  // 3. 生成记录中重试正式任务，沿用当前有效的确认 ID。
  const recordsButton = output.getByRole('button', { name: '生成记录', exact: true })
  const retryButton = dialog => dialog.getByRole('button', { name: '按当前布局重试生成', exact: true })
  const submitRetry = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/render-previews'))
  await recordsButton.click()
  await formal.getByText('测试供应商响应', { exact: true }).waitFor()
  await formal.getByLabel('生成模型').selectOption('qwen-image-3.0')
  await retryButton(formal).click()
  assert.equal((await submitRetry).postDataJSON().confirmationId, 'PROP-ENTRY')
  await formal.getByText('测试供应商响应', { exact: true }).waitFor()
  await returnToScheme()

  // 历史确认的记录只读，不能用新的确认 ID 重试。概念窗口也不能重试正式记录。
  formalHistory.unshift({ ...formalHistory[0], previewId: 'RPRE-OLD', confirmationId: 'PROP-OLD', stale: true,
    errorMessage: '历史方案任务失败', createdAt: new Date(Date.now() + 1000).toISOString() })
  await recordsButton.click()
  await formal.getByText('此记录绑定的方案已失效，请确认当前方案后生成新的效果图。', { exact: true }).waitFor()
  assert.equal(await retryButton(formal).count(), 0)
  formalHistory.push({ ...formalHistory[1], previewId: 'RPRE-IMAGE', status: 'SUCCEEDED', style: '历史', imageUrl: '/uploads/render-previews/example.png' })
  await returnToScheme()
  await output.locator('.scheme-thumbnail').click()
  await formal.locator('.render-image[src$="/example.png"]').waitFor({ state: 'attached' })
  assert.equal(new URL(page.url()).searchParams.get('previewId'), 'RPRE-IMAGE')
  await page.reload()
  await formal.locator('.render-image[src$="/example.png"]').waitFor({ state: 'attached' })
  formalHistory.pop()
  confirmation = { ...confirmation, canvasRevision: canvas.revision - 1 }
  await page.goto(page.url() + '&confirmationId=PROP-ENTRY')
  await formal.getByLabel('生成模型').selectOption('qwen-image-3.0')
  await formal.getByText('请到全案清单确认当前楼层方案。', { exact: true }).waitFor()
  assert.ok(await formal.getByRole('button', { name: '生成方案效果图' }).isDisabled())
  await returnToScheme()
  await enterModel()
  await page.getByTestId('white-model-confirm-view').click()
  await concept.getByText('请在产品选型的「生成记录」中重试正式效果图。', { exact: true }).waitFor()
  assert.equal(await retryButton(concept).count(), 0)
  await concept.getByRole('button', { name: '返回调整视角' }).click()
  await concept.waitFor({ state: 'hidden' })
  await page.goto(schemeUrl)
  await output.waitFor()

  // 4. 未摆家具的房间仍显示白模墙体。
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.kind === 'zone')
  })
  await enterModel()
  const whiteModel = page.getByTestId('white-model-preview')
  await whiteModel.waitFor()
  assert.equal(await whiteModel.getAttribute('data-furniture'), '0', '空房间白模应显示 0 件家具')
  assert.ok(Number(await whiteModel.getAttribute('data-walls')) > 0, '空房间白模仍应生成墙体')
  await page.goto(schemeUrl)
  await whiteModel.waitFor({ state: 'hidden' })

  // 5. 只有 READ 权限的成员能读记录，页面不提供生图或重试操作。
  role = 'USER'
  await page.reload()
  await output.waitFor()
  assert.equal(await output.getByRole('button', { name: 'AI 效果图', exact: true }).count(), 0)
  const writesBeforeReading = canvasWrites
  const rendersBeforeReading = renderWrites
  await recordsButton.click()
  await formal.getByText('历史方案任务失败', { exact: true }).waitFor()
  await formal.getByText('只读成员可查看生成记录。', { exact: true }).waitFor()
  await formal.locator('.render-history-item').nth(1).click()
  await formal.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.equal(await formal.getByRole('button', { name: '生成方案效果图', exact: true }).count(), 0)
  assert.equal(await retryButton(formal).count(), 0)
  assert.equal(canvasWrites, writesBeforeReading)
  assert.equal(renderWrites, rendersBeforeReading)

  // 6. 管理员巡查只读保存记录，手动刷新可查看已落库的新状态。
  role = 'ADMIN'
  const auditedJob = { ...formalHistory[1], previewId: auditedPreviewId, zoneName: zone.name, status: 'RUNNING', errorMessage: null,
    createdAt: new Date(Date.now() + 2000).toISOString() }
  formalHistory.unshift(auditedJob)
  await page.goto(schemeUrl)
  await page.getByTestId('canvas-audit-badge').waitFor()
  await recordsButton.click()
  await formal.getByTestId('render-result-info').locator('summary').first().click()
  await formal.getByText(`${zone.name} · 生成中`, { exact: true }).waitFor()
  await formal.getByText('正在读取记录…', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(auditedDetailReads, 0, '打开巡查记录时不查询进行中任务详情')
  auditedJob.status = 'FAILED'
  auditedJob.errorMessage = '查看已保存的供应商状态'
  await formal.getByRole('button', { name: '刷新记录', exact: true }).click()
  await formal.getByText('查看已保存的供应商状态', { exact: true }).waitFor()
  assert.equal(auditedDetailReads, 0, '手动刷新巡查记录只读取已保存的列表')
  assert.equal(canvasWrites, writesBeforeReading)
  assert.equal(renderWrites, rendersBeforeReading)

  assert.deepEqual(pageErrors, [])
  console.log('产品选型效果图入口通过：概念和正式请求、正式重试与失效记录、只读权限、巡查记录刷新、空房间白模。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
