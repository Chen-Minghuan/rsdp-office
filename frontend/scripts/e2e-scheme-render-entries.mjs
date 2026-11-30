import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 产品选型底部效果图入口专项：确认前概念预览、确认后正式方案、空房间 3D 白模。API 全部模拟。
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
let formalSubmitted = null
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
    code: 200, data: { userId: 'TEST-USER', username: 'test', displayName: 'Alice', role: 'DEALER' },
  } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') {
      return ok([{ projectId, name: '办公总部', customerRequirements: '', floors: [{ projectId, floorId, name: '11F' }] }])
    }
    if (path.endsWith('/canvas')) {
      if (method === 'PUT') canvas = request.postDataJSON()
      return ok(canvas)
    }
    if (path.endsWith('/cart')) return ok([])
    if (path.endsWith('/room-scheme')) return ok({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/room-scheme/slots')) return ok({ activeSlot: 'A', active: [], inactive: [] })
    if (path.endsWith('/proposal-confirmation')) return ok(confirmation)
    if (path.endsWith('/product-bundles')) return ok([])
    if (path.endsWith('/render-previews')) {
      if (method === 'GET') return ok([])
      const body = request.postDataJSON()
      assert.equal(body.expectedSnapshot.furniture[0].productId, product.id)
      if (body.confirmationId) {
        assert.equal(body.confirmationId, 'PROP-ENTRY')
        formalSubmitted = body
        return ok({ ...body, previewId: 'RPRE-FORMAL', purpose: 'CONFIRMED_SCHEME', stale: false,
          snapshot: body.expectedSnapshot, status: 'FAILED', errorMessage: '测试供应商响应', createdAt: new Date().toISOString() })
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
  await page.goto(baseUrl + '/canvas?mode=design&view=products&zoneId=ROOM&floorId=' + floorId)
  await page.getByTestId('product-scheme').waitFor()
  const output = page.locator('.scheme-output')

  // 1. 方案确认前：AI 效果图打开概念预览，不要求确认
  await output.getByRole('button', { name: 'AI 效果图', exact: true }).click()
  const concept = page.getByRole('dialog', { name: '单空间效果预览' })
  await concept.waitFor()
  const conceptGenerate = concept.getByRole('button', { name: '生成效果预览', exact: true })
  assert.equal(await conceptGenerate.isDisabled(), false, '方案确认前概念预览应可生成')
  await conceptGenerate.click()
  await concept.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.ok(conceptSubmitted, '方案确认前应提交概念预览请求')
  assert.equal(conceptSubmitted.confirmationId, undefined, '概念预览请求不能携带确认 ID')
  await concept.getByRole('button', { name: '关闭效果预览' }).click()
  await concept.waitFor({ state: 'hidden' })

  // 2. 方案确认后：生成方案效果图仍走正式方案，携带当前确认 ID
  confirmation = { confirmationId: 'PROP-ENTRY', canvasRevision: canvas.revision, confirmedAt: new Date().toISOString(), current: true }
  await page.reload()
  await page.getByTestId('product-scheme').waitFor()
  await output.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  const formal = page.getByRole('dialog', { name: '方案效果图' })
  await formal.waitFor()
  await formal.getByRole('button', { name: '生成方案效果图', exact: true }).click()
  await formal.getByText('测试供应商响应', { exact: true }).waitFor()
  assert.equal(formalSubmitted?.confirmationId, 'PROP-ENTRY', '正式方案请求必须携带当前确认 ID')
  await formal.getByRole('button', { name: '关闭效果预览' }).click()
  await formal.waitFor({ state: 'hidden' })

  // 3. 未摆家具的房间：3D 白模仍可打开，并显示空房间轮廓
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects = store.objects.filter(item => item.kind === 'zone')
  })
  const whiteModelButton = output.getByRole('button', { name: '3D 白模', exact: true })
  assert.equal(await whiteModelButton.isDisabled(), false, '空房间不应禁用 3D 白模')
  await whiteModelButton.click()
  const whiteModel = page.getByTestId('white-model-preview')
  await whiteModel.waitFor()
  assert.equal(await whiteModel.getAttribute('data-furniture'), '0', '空房间白模应显示 0 件家具')
  assert.ok(Number(await whiteModel.getAttribute('data-walls')) > 0, '空房间白模仍应生成墙体')
  await page.getByRole('button', { name: '关闭 3D 预览' }).click()
  await whiteModel.waitFor({ state: 'hidden' })

  assert.deepEqual(pageErrors, [])
  console.log('产品选型效果图入口通过：确认前 AI 效果图走概念预览，确认后生成方案效果图带确认 ID，空房间可打开 3D 白模。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
