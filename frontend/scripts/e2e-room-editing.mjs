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
  cwd, env: { ...process.env, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) }, stdio: 'ignore',
})

const floorId = 'ROOM-EDIT-FLOOR'
const analysisId = 'ROOM-EDIT-SOURCE'
const room = (id, name, x, reviewUnit, reviewed) => ({
  id, name, kind: 'zone', zoneType: 'OPEN_OFFICE', x, y: 0, w: 6000, h: 4000,
  polygon: [[x, 0], [x + 6000, 0], [x + 6000, 4000], [x, 4000]],
  evidenceKind: 'MANUAL', sourceAnalysisId: analysisId, sourceAnalysisRevision: 1,
  reviewUnit, mmPerSourceUnit: 1, ...(reviewed ? { reviewConfirmation: { status: 'CONFIRMED' } } : {}),
})
const target = room('MAIN', '主房间', 0, 'mm', true)
const furniture = { id: 'DESK', zoneId: target.id, kind: 'furniture', x: 900, y: 700, w: 1500, h: 800, rotation: 0,
  furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '办公桌', productId: 'VARIANT' }
const overlapping = room('OVERLAP', '重叠房间', 5000, 'mm', true)
const pending = room('PENDING', '待复核房间', 12000, 'mm', false)
const uncalibrated = room('UNCALIBRATED', '待校准房间', 20000, 'source', false)
const autoEmpty = room('AUTO_EMPTY', '空空间自动复核', 30000, 'mm', false)
const autoBusy = room('AUTO_BUSY', '非空空间禁止自动复核', 40000, 'mm', false)
const autoBusyFurniture = { ...furniture, id: 'AUTO-BUSY-DESK', zoneId: autoBusy.id, x: autoBusy.x + 900 }
const reviewRequests = []
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="white"/></svg>'
const source = {
  analysisId, analysisRevision: 1, status: 'awaiting_confirm', sourceName: '测试.dxf', inputMode: 'cad',
  previewUrl: 'data:image/svg+xml,' + encodeURIComponent(image),
  drawingBounds: { minX: 0, minY: 0, maxX: 46000, maxY: 4000 },
  rooms: [{ roomId: target.id, label: target.name, polygon: target.polygon }],
}
const files = [{ name: source.sourceName, drawingId: 'DRAWING', analysisId }]
let canvas = { projectId: floorId, revision: 1, mode: 'overview', designZoneId: null, files, blank: false,
  objects: [target, overlapping, pending, uncalibrated, autoEmpty, autoBusy, furniture, autoBusyFurniture] }
let scheme = { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null }
let failActivation = true
let cart = [{ lineId: 'LINE', zoneId: target.id, productId: 'VARIANT', qty: 1 },
  { lineId: 'AUTO-BUSY-CART', zoneId: autoBusy.id, productId: 'VARIANT', qty: 1 }]
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'TEST-USER', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{ projectId: 'ROOM-EDIT', name: '房间编辑回归',
      floors: [{ projectId: 'ROOM-EDIT', floorId, name: '1F' }] }])
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON(), revision: canvas.revision + 1 }
      return ok(canvas)
    }
    if (path.endsWith('/floor-plan/' + analysisId)) return ok(source)
    if (path.endsWith('/layout-reference/source')) return route.fulfill({ contentType: 'image/svg+xml', body: image })
    if (path.endsWith('/layout-reference/recognize')) return ok([])
    const singleReview = path.match(/\/spaces\/([^/]+)\/review-confirm$/)
    if (singleReview && request.method() === 'POST') {
      const zoneId = decodeURIComponent(singleReview[1])
      const confirmSource = request.postDataJSON().confirmSource
      reviewRequests.push({ zoneId, confirmSource })
      const zone = canvas.objects.find(item => item.id === zoneId)
      if (!zone) return route.fulfill({ json: { code: 400, message: '空间不存在', data: null } })
      zone.reviewConfirmation = { status: 'CONFIRMED', confirmSource }
      return ok({ spaceId: zoneId, status: 'CONFIRMED', confirmSource,
        canvasRevision: canvas.revision + 1, confirmedCanvasRevision: canvas.revision })
    }
    if (path.endsWith('/cart')) return ok(cart)
    if (path.endsWith('/room-scheme')) return ok(scheme)
    if (path.endsWith('/room-scheme/clear-selection')) {
      assert.equal(request.postDataJSON().zoneId, target.id)
      cart = []
      canvas = { ...canvas, objects: canvas.objects.map(object => {
        if (object.id !== furniture.id) return object
        const { productId, ...unbound } = object
        return unbound
      }) }
      return ok({ canvas, cart, scheme })
    }
    if (path.endsWith('/room-scheme/activate')) {
      assert.equal(request.postDataJSON().zoneId, target.id)
      if (failActivation) {
        failActivation = false
        return route.fulfill({ json: { code: 409, message: '方案已更新，请重试' } })
      }
      scheme = { activeSlot: request.postDataJSON().targetSlot, alternativeSaved: true, confirmedSlot: null }
      return ok({ canvas, cart, scheme })
    }
    return ok([])
  })
  const page = await context.newPage()
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&zoneId=${target.id}`)
  await page.getByTestId('enter-room').click()
  await page.getByTestId('overlap-enter-dialog').getByText('重叠房间', { exact: false }).waitFor()
  await page.getByTestId('overlap-enter-confirm').click()
  await page.getByTestId('product-scheme').waitFor()

  const create = page.getByRole('button', { name: '新建 Plan B' })
  await create.click()
  await page.getByRole('alert').getByText('方案已更新，请重试', { exact: true }).waitFor()
  await create.click()
  await page.getByText('已创建 Plan B，内容与 Plan A 一致', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Plan B', exact: true }).getAttribute('aria-pressed'), 'true')

  const planA = page.getByRole('button', { name: 'Plan A', exact: true })
  await planA.click()
  await page.getByText('已切换至 Plan A', { exact: true }).waitFor()

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '清空选品', exact: true }).click()
  await page.getByText('已清空当前房间选品', { exact: true }).waitFor()
  await page.locator('.board-element[data-id="DESK"]').waitFor()
  assert.equal(canvas.objects.find(item => item.id === furniture.id).layoutConfirmed, true)

  await page.locator('[data-space-id="PENDING"]').click()
  await page.getByRole('alert').getByText('当前空间待复核确认', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('zoneId'), target.id, '待复核的房间不能替换当前房间')

  await page.getByTestId('tab-auto-layout').click()
  await page.getByTestId('mixed-layout-reference').click()
  await page.getByTestId('reference-clear-and-recognize').click()
  const sourceRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/layout-reference/source'))
  await page.getByTestId('reference-clear-confirm-ok').click()
  await sourceRequest

  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`)
  // 清单会优先选中仍有内容的待确认空间；新增用例后须显式返回主房间。
  await page.getByTestId('proposal-space-item').filter({ has: page.getByText('主房间', { exact: true }) }).click()
  const detail = page.getByRole('region', { name: '主房间详情' })
  await detail.getByRole('button', { name: '确认空间', exact: true }).click()
  await detail.getByRole('button', { name: '空间已确认', exact: true }).waitFor()
  scheme = { ...scheme, confirmedSlot: 'B' }
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&mode=design&view=products&zoneId=${target.id}`)
  await page.getByText('已确认使用 Plan B，请在项目清单取消确认后切换。', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Plan A', exact: true }).isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: 'Plan B', exact: true }).isDisabled(), true)
  await page.getByTestId('exit-room').click()
  await page.getByTestId('enter-room').waitFor()

  // 非空待复核空间不能借入房自动复核；人工确认不受此限制。
  await page.locator('[data-review-space-id="AUTO_BUSY"]').click()
  await page.getByTestId('enter-room').click()
  await page.locator('.review-toast').filter({ hasText: '不能自动复核' }).waitFor()
  assert.equal(reviewRequests.length, 0, '有家具和购物车的空间不得发起 SYSTEM_AUTO 复核')
  assert.equal(await page.getByTestId('product-scheme').count(), 0, '非空空间未复核时不能进入房间')
  await page.getByTestId('confirm-review-AUTO_BUSY').click()
  await page.getByTestId('confirm-review-AUTO_BUSY').waitFor({ state: 'detached' })
  assert.deepEqual(reviewRequests.at(-1), { zoneId: autoBusy.id, confirmSource: 'MANUAL' }, '非空空间仍可人工复核')
  await page.getByTestId('enter-room').click()
  await page.getByTestId('product-scheme').waitFor()
  await page.getByTestId('exit-room').click()
  await page.getByTestId('enter-room').waitFor()

  // 完全为空的空间保留原有入房自动复核。
  await page.locator('[data-review-space-id="AUTO_EMPTY"]').click()
  await page.getByTestId('enter-room').click()
  await page.getByTestId('product-scheme').waitFor()
  assert.deepEqual(reviewRequests.at(-1), { zoneId: autoEmpty.id, confirmSource: 'SYSTEM_AUTO' })
  assert.equal(await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    .zones.find(zone => zone.id === 'AUTO_EMPTY').reviewConfirmation?.status), 'CONFIRMED')
  await page.getByTestId('exit-room').click()
  await page.getByTestId('enter-room').waitFor()
  console.log('房间方案、人工/自动复核内容门禁、原图摆位和重叠空间清单确认通过（模拟 API）')
} finally {
  await browser?.close()
  app.kill()
}
