import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 家具阵列 UI 回归（模拟 API + 独立预览服务）：选中家具→阵列面板→虚线预览=提交副本→Ctrl+Z 撤销。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '阵列回归测试',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({ json: { code: 200, data: path === '/api/v1/office/projects' ? [project] : null } })
  })
  const storageKey = 'rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001'
  const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)
  const furnitureItems = async () => (await state()).objects.filter(item => item.kind === 'furniture')
  const waitFurnitureCount = count => page.waitForFunction(([key, expected]) => {
    const draft = JSON.parse(localStorage.getItem(key))
    return draft?.objects.filter(item => item.kind === 'furniture').length === expected
  }, [storageKey, count])
  const canvas = page.getByTestId('office-design-canvas')
  const item = id => canvas.locator(`[data-id="${id}"]`)

  await page.goto(baseUrl + '/canvas', { waitUntil: 'networkidle' })
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.evaluate(key => {
    const draft = JSON.parse(localStorage.getItem(key)) || {}
    const zone = {
      id: 'ROOM', kind: 'zone', x: 0, y: 0, w: 12000, h: 8000, name: '测试房间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue',
      reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry',
      polygon: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]],
    }
    const furniture = (id, x, y, manual = {}) => ({ id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight-desk-only', productId: '', label: id, x, y, w: 800, h: 500, rotation: 0, layoutConfirmed: true, ...manual })
    draft.objects = [
      zone,
      furniture('A', 1000, 800),
      furniture('B', 3000, 2000),
      furniture('C', 6000, 3200),
    ]
    draft.files = []
    draft.cart = []
    draft.undoStack = []
    draft.redoStack = []
    draft.floorPlan = null
    draft.spaceTemplate = null
    draft.canvasMode = 'overview'
    draft.designZoneId = null
    draft.canvasRevision = 1
    draft.savedCanvasRevision = 1
    draft.blank = false
    localStorage.setItem(key, JSON.stringify(draft))
  }, storageKey)
  await page.goto(baseUrl + '/canvas?mode=design&zoneId=ROOM', { waitUntil: 'networkidle' })
  await canvas.waitFor()
  assert.equal(await page.getByTestId('toolbar-primitives').count(), 0, '通用图元入口仍为撤销状态')
  assert.equal(await page.getByTestId('array-toggle').count(), 0, '未选中家具时不显示阵列入口')

  await item('A').click()
  await page.getByTestId('array-toggle').waitFor()
  assert.equal(await page.getByTestId('arrange-toggle').count(), 0, '对齐入口已撤销')
  await page.getByTestId('array-toggle').click()
  await page.getByTestId('array-panel').waitFor()
  assert.equal(await page.getByTestId('array-gap-x').inputValue(), '0', '横向间距默认 0')
  assert.equal(await page.getByTestId('array-gap-y').inputValue(), '800', '纵向间距默认 800（自动布局紧凑排间距）')
  assert.equal(await page.getByTestId('array-preview-button').count(), 0, '预览阵列按钮已移除')
  assert.equal(await page.getByTestId('clear-array-preview').count(), 0, '清除预览按钮已移除')
  assert.doesNotMatch(await page.getByTestId('array-panel').innerText(), /虚线为阵列副本位置|提交后与预览一致/)
  await page.getByTestId('array-preview').first().waitFor()
  assert.equal(await page.getByTestId('array-preview').count(), 3, '打开面板即按默认参数显示预览')
  const defaultPreview = await page.getByTestId('array-preview').evaluateAll(elements => elements
    .map(el => [Math.round(parseFloat(el.style.left)), Math.round(parseFloat(el.style.top))])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]))
  assert.deepEqual(defaultPreview, [[1000, 2100], [1800, 800], [1800, 2100]], '默认 0/800 间距预览位置')
  await page.getByTestId('array-toggle').click()
  assert.equal(await page.getByTestId('array-preview').count(), 0, '关闭面板虚线预览消失')
  await page.getByTestId('array-toggle').click()
  await page.getByTestId('array-preview').first().waitFor()
  await page.getByTestId('array-gap-x').fill('200')
  await page.getByTestId('array-gap-y').fill('300')
  await page.waitForFunction(() => {
    const elements = [...document.querySelectorAll('[data-testid="array-preview"]')]
    return elements.length === 3 && elements.some(el => el.style.left === '2000px')
  })
  const preview = await page.getByTestId('array-preview').evaluateAll(elements => elements
    .map(el => [Math.round(parseFloat(el.style.left)), Math.round(parseFloat(el.style.top))])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]))
  assert.equal(preview.length, 3, '2×2 阵列生成 3 个副本预览')
  assert.deepEqual(preview, [[1000, 1600], [2000, 800], [2000, 1600]])
  assert.equal((await furnitureItems()).length, 3, '预览不改原家具数量')
  await page.getByTestId('apply-array-preview').click()
  await waitFurnitureCount(6)
  const afterArray = await furnitureItems()
  const copies = afterArray.filter(f => !['A', 'B', 'C'].includes(f.id))
  assert.deepEqual(copies.map(f => [f.x, f.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), preview, '提交副本位置与预览一致')
  const byPosition = (item, x, y) => item.x === x && item.y === y
  const sourceMain = afterArray.find(f => f.id === 'A')
  assert.equal(sourceMain.manualDeskRole, 'main', '原主桌保持主桌')
  assert.ok(sourceMain.manualGroupId?.startsWith('array-mg:'), '原主桌补齐阵列分组 ID')
  const row0Copy = copies.find(f => byPosition(f, 2000, 800))
  const row1Main = copies.find(f => byPosition(f, 1000, 1600))
  const row1Continuation = copies.find(f => byPosition(f, 2000, 1600))
  assert.equal(row0Copy.manualDeskRole, 'continuation', '第一排副本续桌')
  assert.equal(row0Copy.manualGroupId, sourceMain.manualGroupId, '第一排副本与原主桌同组')
  assert.equal(row0Copy.manualParentId, 'A', '第一排续桌挂原主桌')
  assert.equal(row1Main.manualDeskRole, 'main', '第二排首件为新主桌')
  assert.notEqual(row1Main.manualGroupId, sourceMain.manualGroupId, '第二排单独成组')
  assert.equal(row1Continuation.manualDeskRole, 'continuation', '第二排其余为续桌')
  assert.equal(row1Continuation.manualGroupId, row1Main.manualGroupId, '第二排续桌与本排主桌同组')
  assert.equal(row1Continuation.manualParentId, row1Main.id, '第二排续桌挂本排主桌')
  assert.equal(byPosition(afterArray.find(f => f.id === 'B'), 3000, 2000).manualDeskRole, undefined, '未选家具不受影响')
  assert.match(await canvas.innerText(), /主桌/)
  assert.match(await canvas.innerText(), /续桌/)
  await page.keyboard.press('Control+z')
  await waitFurnitureCount(3)
  const afterUndo = await furnitureItems()
  assert.equal(afterUndo.length, 3, 'Ctrl+Z 撤销阵列生成副本')
  assert.equal(afterUndo.find(f => f.id === 'A').manualDeskRole, undefined, '撤销恢复原主桌状态')
  assert.equal(afterUndo.find(f => f.id === 'A').manualGroupId, undefined, '撤销恢复原分组')
  assert.equal(errors.length, 0, '无页面脚本异常：' + errors.join(' | '))
  console.log('furniture array preview/apply/undo e2e passed; align/primitives remain removed')
} finally {
  await browser?.close().catch(() => {})
  app.kill()
}
