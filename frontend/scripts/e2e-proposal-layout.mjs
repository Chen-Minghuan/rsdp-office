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
const projectId = 'PROJECT-LAYOUT'
const floorId = 'FLOOR-LAYOUT'
const zone = {
  id: 'PLAN-L', kind: 'zone', name: '测试办公室', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue',
  x: -6000, y: -4000, w: 8000, h: 6000, reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' },
  polygon: [[-6000,-4000],[2000,-4000],[2000,-1000],[-1000,-1000],[-1000,2000],[-6000,2000]],
}
const objects = [zone,
  { id: 'DESK-A', kind: 'furniture', zoneId: zone.id, productId: '', furnitureTemplateId: 'desk-l', x: -5000, y: -3000, w: 1400, h: 1400, rotation: 90, mirrorX: true },
  { id: 'DESK-B', kind: 'furniture', zoneId: zone.id, productId: '', furnitureTemplateId: 'desk-straight', x: -3000, y: -3000, w: 1200, h: 600, rotation: 0 },
]
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'DEALER' },
  } }))
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId, name: '排版预览项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
      collaborators: [], referenceImages: [], floors: [{ projectId, floorId, name: '1F', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/projects/budgets') return ok({ [projectId]: { budgetTotal: 0, budgetStatus: 'PENDING_PRICING' } })
    if (path === '/api/v1/office/products') return ok([])
    if (path === `/api/v1/office/projects/${floorId}/canvas`) return ok({
      projectId: floorId, revision: 1, mode: 'design', designZoneId: null, objects, files: [], blank: false, schemeToken: 'TOKEN-LAYOUT',
    })
    if (path === `/api/v1/office/projects/${floorId}/cart`) return ok([])
    return ok([])
  })
  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`, { waitUntil: 'networkidle' })
  const thumb = page.locator('.preset-layout-thumb .layout-plan-preview').first()
  await thumb.waitFor()
  assert.equal(await thumb.locator('[data-placement-id]').count(), 2)
  assert.equal((await thumb.locator('polygon').first().getAttribute('points')).split(' ').length, 6)
  await page.locator('.layout-panel').first().click()
  const detail = page.locator('.layout-plan-detail .layout-plan-preview')
  await detail.waitFor()
  assert.equal(await detail.locator('[data-placement-id]').count(), 2)
  assert.match(await detail.locator('[data-placement-id="DESK-A"]').getAttribute('transform'), /rotate\(90\) scale\(-1 1\)/)
  assert.equal(await thumb.getAttribute('viewBox'), await detail.getAttribute('viewBox'))
  for (const width of [1600, 720, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const bounds = await detail.boundingBox()
    assert.ok(bounds && bounds.width > 0 && bounds.height > 0, `${width}px 下排版详情必须可见`)
  }
  assert.deepEqual(errors, [])
  console.log('PASS: current grouped proposal layout preview, L contour, rotation/mirror and responsive detail')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
