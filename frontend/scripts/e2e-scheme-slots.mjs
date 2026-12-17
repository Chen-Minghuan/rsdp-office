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

const floorId = 'SCHEME-SLOTS-FLOOR'
const zone = {
  id: 'ROOM', kind: 'zone', name: '方案测试空间', zoneType: 'EXECUTIVE_OFFICE', x: 0, y: 0, w: 6000, h: 4000,
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], reviewUnit: 'mm', evidenceKind: 'MANUAL',
  reviewConfirmation: { status: 'CONFIRMED' },
}
const product = { id: 'SKU', variantId: 'SKU', rspuId: 'RSPU', name: '胡桃木办公桌', variant: '1400×700', widthMm: 1400, depthMm: 700 }
const desk = {
  id: 'DESK', kind: 'furniture', zoneId: zone.id, furnitureTemplateId: 'desk-straight', label: '办公桌',
  x: 900, y: 700, w: 1400, h: 700, rotation: 0, layoutConfirmed: true, productId: product.id,
  productSelection: { cartLineId: 'LINE', product },
}
let canvas = { projectId: floorId, revision: 1, mode: 'design', designZoneId: zone.id, files: [], blank: false, objects: [zone, desk] }
let cart = [{ lineId: 'LINE', zoneId: zone.id, zoneName: zone.name, projectId: floorId, productId: product.id, qty: 1 }]
let activeSlot = 'A'
let confirmedSlot = null
const inactive = new Map()
const order = ['A', 'B', 'C']
const created = () => order.filter(slot => slot === activeSlot || inactive.has(slot))
const state = () => ({ activeSlot, alternativeSaved: created().length > 1, confirmedSlot, slots: created() })
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'TEST-USER', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{ projectId: 'SCHEME-SLOTS', name: '三方案测试', floors: [{ projectId: 'SCHEME-SLOTS', floorId, name: '1F' }] }])
    if (path.endsWith('/canvas')) {
      if (request.method() === 'PUT') canvas = { ...canvas, ...request.postDataJSON() }
      return ok(canvas)
    }
    if (path.endsWith('/cart')) return ok(cart)
    if (path.endsWith('/room-scheme/slots')) {
      const summarize = objects => objects.filter(item => item.kind === 'furniture' && item.zoneId === zone.id).map(item => ({
        id: item.id, label: item.label, productName: item.productSelection?.product?.name ?? null, w: item.w, h: item.h,
      }))
      const bySlot = Object.fromEntries(created().map(slot => [slot, summarize(slot === activeSlot ? canvas.objects : inactive.get(slot)?.objects || [])]))
      return ok({ activeSlot, active: bySlot[activeSlot], inactive: bySlot[created().find(slot => slot !== activeSlot)] || [], bySlot })
    }
    if (path.endsWith('/room-scheme')) return ok(state())
    if (path.includes('/room-scheme/')) {
      const action = path.split('/').at(-1)
      const body = request.postDataJSON()
      if (action === 'confirm-choice') {
        assert.ok(created().length > 1)
        confirmedSlot = activeSlot
        return ok(state())
      }
      if (action === 'cancel-choice') {
        confirmedSlot = null
        return ok(state())
      }
      assert.equal(action, 'activate')
      assert.equal(confirmedSlot, null, '已确认的方案不能切换')
      assert.equal(body.revision, canvas.revision)
      if (!created().includes(body.targetSlot)) {
        assert.equal(body.targetSlot, order.find(slot => !created().includes(slot)), '只能按 A→B→C 创建')
      }
      const previous = { objects: canvas.objects, cart }
      const incoming = inactive.get(body.targetSlot) || previous
      inactive.delete(body.targetSlot)
      inactive.set(activeSlot, previous)
      activeSlot = body.targetSlot
      canvas = { ...canvas, objects: structuredClone(incoming.objects), revision: canvas.revision + 1, schemeToken: `TOKEN-${canvas.revision + 1}` }
      cart = structuredClone(incoming.cart)
      return ok({ canvas, cart, scheme: state() })
    }
    return ok([])
  })

  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&mode=design&view=products&zoneId=${zone.id}`, { waitUntil: 'networkidle' })
  await page.getByTestId('product-scheme').waitFor()
  const designResizer = page.getByRole('separator', { name: '拖动调整侧边栏宽度', exact: true })
  const asideBodyStyles = () => page.evaluate(() => ({
    cursor: document.body.style.cursor,
    userSelect: document.body.style.userSelect,
  }))
  const initialBodyStyles = await asideBodyStyles()
  const expectedBodyStyles = { cursor: 'default', userSelect: 'text' }
  await page.evaluate(styles => Object.assign(document.body.style, styles), expectedBodyStyles)

  async function beginSidebarResize() {
    const box = await designResizer.boundingBox()
    assert.ok(box, '设计侧栏拖把手应可定位')
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    assert.deepEqual(await asideBodyStyles(), { cursor: 'col-resize', userSelect: 'none' })
    return { x, y }
  }

  const initialViewport = page.viewportSize()
  const narrowDrag = await beginSidebarResize()
  await page.mouse.move(narrowDrag.x - 30, narrowDrag.y)
  await page.setViewportSize({ ...initialViewport, width: 1100 })
  await designResizer.waitFor({ state: 'detached' })
  assert.deepEqual(await asideBodyStyles(), expectedBodyStyles, '窄屏卸载拖把手时立即恢复原页面样式')
  await page.mouse.up()
  assert.deepEqual(await asideBodyStyles(), expectedBodyStyles, '松手后页面仍可选择文本')
  await page.setViewportSize(initialViewport)
  await designResizer.waitFor()

  await designResizer.evaluate(element => {
    element.addEventListener('gotpointercapture', event => { element.dataset.resizePointerId = String(event.pointerId) }, { once: true })
  })
  const captureDrag = await beginSidebarResize()
  await page.mouse.move(captureDrag.x - 1, captureDrag.y)
  await page.locator('[data-resize-pointer-id]').waitFor()
  await designResizer.evaluate(element => {
    const id = Number(element.dataset.resizePointerId)
    delete element.dataset.resizePointerId
    if (!element.hasPointerCapture(id)) throw new Error('拖把手未捕获指针')
    element.releasePointerCapture(id)
  })
  await page.mouse.move(captureDrag.x - 10, captureDrag.y)
  await page.waitForFunction(styles => document.body.style.cursor === styles.cursor
    && document.body.style.userSelect === styles.userSelect, expectedBodyStyles)
  await page.mouse.up()
  assert.deepEqual(await asideBodyStyles(), expectedBodyStyles, '丢失指针捕获时停止拖宽并恢复文本选择')
  await page.evaluate(styles => Object.assign(document.body.style, styles), initialBodyStyles)

  const plan = name => page.getByRole('button', { name: `Plan ${name}`, exact: true })
  const waitForActive = name => page.waitForFunction(expected =>
    document.querySelector('[aria-label="房间方案"] button[aria-pressed="true"]')?.textContent?.trim() === `Plan ${expected}`, name)
  assert.equal(await plan('A').getAttribute('aria-pressed'), 'true')
  assert.equal(await plan('B').count(), 0)
  await page.getByRole('button', { name: '新建 Plan B', exact: true }).click()
  await waitForActive('B')
  await page.getByRole('button', { name: '新建 Plan C', exact: true }).click()
  await waitForActive('C')
  for (const name of order) assert.equal(await plan(name).count(), 1)
  assert.equal(await page.getByRole('button', { name: /^新建 Plan / }).count(), 0)
  assert.equal(inactive.size, 2)
  assert.equal(canvas.objects.find(item => item.id === desk.id).productId, product.id, '新槽复制当前激活方案')

  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`, { waitUntil: 'networkidle' })
  const banner = page.getByTestId('proposal-scheme-choice-issues')
  await banner.getByText('1 个空间待确认方案', { exact: true }).waitFor()
  await banner.locator('summary').click()
  await banner.getByText('已创建 Plan A、Plan B、Plan C，请确认使用哪个方案', { exact: true }).waitFor()
  assert.equal(await banner.locator('.scheme-choice-plan').count(), 3)
  assert.equal(await banner.getByText('1 件家具', { exact: true }).count(), 3)
  await page.getByRole('button', { name: '确认方案', exact: true }).click()
  const precheck = page.getByTestId('proposal-precheck-modal')
  await precheck.getByText('方案选择未确认', { exact: true }).waitFor()
  await precheck.getByText(zone.name, { exact: true }).click()
  await page.getByTestId('scheme-choice-confirm').click()
  await page.getByText(`${zone.name} 已确认使用 Plan C`, { exact: true }).waitFor()
  for (const name of order) assert.equal(await plan(name).isDisabled(), true, `确认后 Plan ${name} 锁定`)
  assert.equal(await plan('C').getAttribute('aria-pressed'), 'true')
  await page.getByTestId('scheme-choice-cancel').click()
  await banner.waitFor({ state: 'visible' })
  assert.equal(await plan('A').isEnabled(), true)
  await plan('A').click()
  await waitForActive('A')
  assert.equal(confirmedSlot, null)
  assert.deepEqual(pageErrors, [])
  console.log('Plan A/B/C 独立 UI 模拟通过：顺序创建、复制当前槽、三槽摘要、确认/取消锁定与取消后切换')
} finally {
  await browser?.close()
  app.kill()
}
