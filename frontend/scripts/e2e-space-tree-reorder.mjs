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
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
let browser
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitUntil(check, message, timeout = 15000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(100)
  }
  throw new Error(message)
}

const PROJECT_ID = 'OFFICE-REORDER'
const FLOOR_1 = 'OFFICE-REORDER'
const FLOOR_2 = 'OFLR-REORDER-2'
const OTHER_PROJECT = 'OFFICE-OTHER-REORDER'
const zone = (id, name, x) => ({
  id, kind: 'zone', name, zoneType: 'OPEN_OFFICE', displayCategory: 'FUNC:OFFICE',
  x, y: 0, w: 4000, h: 3000, polygon: [[x, 0], [x + 4000, 0], [x + 4000, 3000], [x, 3000]],
  reviewUnit: 'mm', confirmed: false, source: 'recognition', sourceAnalysisId: 'ANALYSIS-ORDER',
})
const space = (spaceId, name, sortOrder, canvasZoneId) => ({
  spaceId, name, sortOrder, canvasZoneId, functionalZone: 'FUNC:OFFICE',
})
const canvasRecords = {
  [FLOOR_1]: {
    projectId: FLOOR_1, revision: 4, canvasVersion: 'cv-1', schemeToken: 'scheme-4', mode: 'overview', designZoneId: null, blank: false,
    files: [], objects: [zone('Z-A', '大厅', 0), zone('Z-B', '茶水间', 5000), zone('Z-C', '会议室', 10000)],
  },
  [FLOOR_2]: {
    projectId: FLOOR_2, revision: 2, canvasVersion: 'cv-2', schemeToken: 'scheme-2', mode: 'overview', designZoneId: null, blank: false,
    files: [], objects: [zone('Z-D', '二层办公室', 0), zone('Z-E', '二层会议室', 5000)],
  },
}
const structureData = {
  projectId: PROJECT_ID, revision: 3,
  floors: [
    { floorId: FLOOR_1, floorName: '1F', sortOrder: 1, spaceMode: 'DRAWING_RECOGNITION', zones: [], ungroupedSpaces: [
      space('SP-A', '大厅', 0, 'Z-A'), space('SP-B', '茶水间', 1, 'Z-B'), space('SP-C', '会议室', 2, 'Z-C'),
    ] },
    { floorId: FLOOR_2, floorName: '2F', sortOrder: 2, spaceMode: 'DRAWING_RECOGNITION', zones: [], ungroupedSpaces: [
      space('SP-D', '二层办公室', 0, 'Z-D'), space('SP-E', '二层会议室', 1, 'Z-E'), space('SP-F', '二层未画空间', 2, null),
    ] },
  ],
  deletedFloorIds: [], deletedZoneIds: [], deletedSpaceIds: [], newFunctionalZoneNames: [],
}
let readOnlyMode = false
let failOrder = false
let pendingOrderFailure
let structureReads = 0
const orderRequests = []
const ordinaryCanvasWrites = []

const projectPayload = () => ({
  projectId: PROJECT_ID, name: '拖拽排序测试项目', auditView: false,
  leader: { userId: 'EDITOR', username: 'editor', displayName: '编辑者', role: 'USER', permissions: ['READ', 'EDIT'] },
  collaborators: [{ userId: 'VIEWER', username: 'viewer', displayName: '只读用户', role: 'USER', permissions: ['READ'] }],
  floors: [
    { projectId: PROJECT_ID, floorId: FLOOR_1, name: '1F', floorName: '1F', sortOrder: 1, spaceMode: 'DRAWING_RECOGNITION' },
    { projectId: PROJECT_ID, floorId: FLOOR_2, name: '2F', floorName: '2F', sortOrder: 2, spaceMode: 'DRAWING_RECOGNITION' },
  ],
})

try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('预览服务启动失败，请先执行 pnpm build')
    await sleep(200)
  }
  assert.ok(ready, '预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  await context.route('**/api/auth/me', route => route.fulfill({
    json: { code: 200, data: readOnlyMode
      ? { userId: 'VIEWER', username: 'viewer', displayName: '只读用户', role: 'USER', permissions: ['READ'] }
      : { userId: 'EDITOR', username: 'editor', displayName: '编辑者', role: 'USER', permissions: ['READ', 'EDIT'] } },
  }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const respond = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })

    if (path === '/api/v1/office/projects') return respond([projectPayload(), {
      ...projectPayload(), projectId: OTHER_PROJECT, name: '项目 B',
      floors: [{ projectId: OTHER_PROJECT, floorId: OTHER_PROJECT, name: '1F' }],
    }])
    if (path === `/api/v1/office/projects/${OTHER_PROJECT}/space-structure`) return respond({
      projectId: OTHER_PROJECT, revision: 1, floors: [{ floorId: OTHER_PROJECT, floorName: '1F',
        zones: [], ungroupedSpaces: [space('B-PENDING', '项目 B 待画空间', 0, null)] }],
    })
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path.endsWith('/room-scheme')) return respond({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null, slots: [] })
    const canvasMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/canvas$/)
    if (canvasMatch) {
      const floorId = canvasMatch[1]
      if (request.method() === 'GET') return respond(canvasRecords[floorId] || null)
      if (request.method() === 'PUT') {
        ordinaryCanvasWrites.push({ floorId, body: request.postDataJSON() })
        canvasRecords[floorId] = { ...canvasRecords[floorId], ...request.postDataJSON(), canvasVersion: 'cv-updated' }
        return respond(canvasRecords[floorId])
      }
    }
    const cartMatch = path.match(/^\/api\/v1\/office\/projects\/([^/]+)\/cart$/)
    if (cartMatch && request.method() === 'GET') return respond([])
    if (path === `/api/v1/office/projects/${PROJECT_ID}/space-structure` && request.method() === 'GET') {
      structureReads++
      return respond(structuredClone(structureData))
    }
    const orderMatch = path.match(new RegExp(`^/api/v1/office/projects/${PROJECT_ID}/space-structure/floors/([^/]+)/order$`))
    if (orderMatch && request.method() === 'PUT') {
      const body = request.postDataJSON()
      orderRequests.push({ floorId: orderMatch[1], body })
      if (failOrder) {
        if (pendingOrderFailure) await pendingOrderFailure
        return route.fulfill({ status: 500, json: { code: 500, message: '模拟排序保存失败', data: null } })
      }
      const floor = structureData.floors.find(item => item.floorId === orderMatch[1])
      for (const item of floor.ungroupedSpaces) item.sortOrder = body.spaceIds.indexOf(item.spaceId)
      structureData.revision += 1
      return respond(structuredClone(structureData))
    }
    return respond(path.includes('/canvas') || path === `/api/v1/office/projects/${PROJECT_ID}` ? null : [])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${baseUrl}/workspace/project-bench?view=overview&floorId=${FLOOR_1}`, { waitUntil: 'networkidle' })
  const tree = page.getByTestId('spatial-structure-tree')
  await tree.waitFor()
  const floor1Node = tree.locator('.floor-node').filter({ has: page.locator(`[data-floor-id="${FLOOR_1}"]`) }).first()
  await floor1Node.locator('.row').first().waitFor()
  const sidebarNames = () => floor1Node.locator('.row span.truncate').allTextContents()
  const tableNames = () => page.locator('table[aria-label="当前楼层房间进度"] .room-name-link').allTextContents()

  assert.deepEqual(await sidebarNames(), ['大厅', '茶水间', '会议室'])
  assert.deepEqual(await tableNames(), ['大厅', '茶水间', '会议室'])
  assert.equal(await floor1Node.locator('[data-drag-handle]').count(), 0, '不依赖拖拽手柄，整行直接拖')
  const baselineCanvasWrites = ordinaryCanvasWrites.length

  async function dragRow(sourceRow, targetRow, targetEdge = 'bottom') {
    const sourceBox = await sourceRow.boundingBox()
    const targetBox = await targetRow.boundingBox()
    assert.ok(sourceBox && targetBox, '拖拽源和目标行必须可见')
    const startX = sourceBox.x + Math.min(45, sourceBox.width / 2)
    const startY = sourceBox.y + sourceBox.height / 2
    const endX = targetBox.x + Math.min(45, targetBox.width / 2)
    const endY = targetEdge === 'bottom' ? targetBox.y + targetBox.height - 2 : targetBox.y + 2
    await page.mouse.move(startX, startY)
    await page.mouse.down({ button: 'left' })
    await page.mouse.move(startX + 1, startY + 10, { steps: 3 })
    await page.mouse.move(endX, endY, { steps: 12 })
    await page.mouse.up({ button: 'left' })
  }

  const firstSource = floor1Node.locator('.row').filter({ hasText: '大厅' }).first()
  const lastTarget = floor1Node.locator('.row').filter({ hasText: '会议室' }).first()
  await dragRow(firstSource, lastTarget, 'bottom')
  await waitUntil(async () => (await sidebarNames()).join('|') === '茶水间|会议室|大厅', '拖拽后左侧结构树未变成茶水间/会议室/大厅')
  assert.deepEqual(await tableNames(), ['茶水间', '会议室', '大厅'], '下面空间规划表格应跟随结构树顺序')
  assert.equal(orderRequests.length, 1, '拖拽松手自动调用一次排序接口')
  assert.deepEqual(orderRequests[0].body.spaceIds, ['SP-B', 'SP-C', 'SP-A'])
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '拖拽松手不得触发点击进入房间')
  assert.equal(ordinaryCanvasWrites.length, baselineCanvasWrites, '拖拽排序不得触发画布几何保存')

  await page.evaluate(async () => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    office.addObject({ id: 'ORDER-NOTE', kind: 'note', text: '备注', x: 100, y: 100 })
    await office.flushPendingCanvasSave()
  })
  assert.ok(ordinaryCanvasWrites.some(write => write.body.objects.some(object => object.id === 'ORDER-NOTE')))
  await page.reload({ waitUntil: 'networkidle' })
  await floor1Node.locator('.row').first().waitFor()
  assert.deepEqual(await sidebarNames(), ['茶水间', '会议室', '大厅'], '刷新后左侧顺序保持')
  assert.deepEqual(await tableNames(), ['茶水间', '会议室', '大厅'], '刷新后表格顺序保持')

  // 跨楼层拖到 2F 行：不保存、不改变 1F 顺序。
  const floor2Line = tree.locator('.floor-line').filter({ hasText: '2F' }).first()
  await floor2Line.click()
  const floor2Row = tree.locator('.floor-node').filter({ has: page.locator(`[data-floor-id="${FLOOR_2}"]`) }).locator('.row').first()
  await floor2Row.waitFor()
  await dragRow(floor1Node.locator('.row').filter({ hasText: '大厅' }).first(), floor2Row, 'bottom')
  await sleep(300)
  assert.equal(orderRequests.length, 1, '跨楼层拖拽不得保存')
  assert.deepEqual(await sidebarNames(), ['茶水间', '会议室', '大厅'])
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '跨楼层拖拽不得触发导航')

  // 搜索过滤时禁止拖拽。
  await tree.getByRole('button', { name: '搜索空间', exact: true }).click()
  const searchInput = tree.locator('label.space-search input')
  await searchInput.waitFor()
  await searchInput.fill('茶水')
  await dragRow(tree.locator('.row').filter({ hasText: '茶水间' }).first(), tree.locator('.row').filter({ hasText: '茶水间' }).first(), 'top')
  await sleep(200)
  assert.equal(orderRequests.length, 1, '搜索关键字非空时不得拖拽排序')
  await searchInput.fill('')

  // 保存失败：恢复原顺序且不离开当前页。
  failOrder = true
  await dragRow(floor1Node.locator('.row').filter({ hasText: '茶水间' }).first(), floor1Node.locator('.row').filter({ hasText: '大厅' }).first(), 'bottom')
  await waitUntil(() => orderRequests.length === 2, '失败场景应发出排序请求')
  await waitUntil(async () => (await sidebarNames()).join('|') === '茶水间|会议室|大厅', '排序保存失败后结构树应恢复原顺序')
  assert.deepEqual(await tableNames(), ['茶水间', '会议室', '大厅'], '排序失败后表格也恢复原顺序')
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench')
  failOrder = false

  // 位移小于 5px 仍按普通点击处理，触发未绑定规划空间原有的跳转逻辑。
  const tinyRow = tree.locator('.row').filter({ hasText: '二层未画空间' }).first()
  await tinyRow.scrollIntoViewIfNeeded()
  const tinyBox = await tinyRow.boundingBox()
  assert.ok(tinyBox)
  await page.mouse.move(tinyBox.x + 30, tinyBox.y + tinyBox.height / 2)
  await page.mouse.down({ button: 'left' })
  await page.mouse.move(tinyBox.x + 32, tinyBox.y + tinyBox.height / 2 + 2, { steps: 2 })
  await page.mouse.up({ button: 'left' })
  await page.waitForURL(url => new URL(url).pathname === '/canvas' && new URL(url).searchParams.get('drawSpaceId') === 'SP-F')

  // A 保存失败时 B 已加载，迟到的失败不能替换 B 的结构。
  await page.goto(`${baseUrl}/workspace/project-bench?view=overview&floorId=${FLOOR_1}`, { waitUntil: 'networkidle' })
  await floor1Node.locator('.row').first().waitFor()
  let releaseFailure
  pendingOrderFailure = new Promise(resolve => { releaseFailure = resolve })
  failOrder = true
  await dragRow(floor1Node.locator('.row').filter({ hasText: '茶水间' }).first(), floor1Node.locator('.row').filter({ hasText: '大厅' }).first(), 'bottom')
  await waitUntil(() => orderRequests.length === 3, 'A 的排序请求已提交')
  await page.evaluate(async url => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push(url)
  }, '/workspace/project-bench?view=overview&floorId=' + OTHER_PROJECT)
  const pending = tree.getByText('项目 B 待画空间', { exact: true })
  await pending.waitFor()
  const readsBeforeFailure = structureReads
  const failedResponse = page.waitForResponse(response => response.status() === 500 && response.url().endsWith('/order'))
  releaseFailure()
  await failedResponse
  await page.waitForLoadState('networkidle')
  assert.equal(structureReads, readsBeforeFailure, '已经切到 B，A 的失败不应刷新 A')
  assert.equal(await pending.isVisible(), true, 'B 的待画空间继续显示')
  failOrder = false
  pendingOrderFailure = undefined

  // 只读成员不能拖拽排序。
  readOnlyMode = true
  await page.goto(`${baseUrl}/workspace/project-bench?view=overview&floorId=${FLOOR_1}`, { waitUntil: 'networkidle' })
  await floor1Node.locator('.row').first().waitFor()
  await dragRow(floor1Node.locator('.row').filter({ hasText: '会议室' }).first(), floor1Node.locator('.row').filter({ hasText: '茶水间' }).first(), 'top')
  await sleep(300)
  assert.equal(orderRequests.length, 3, '只读用户拖拽不得调用排序接口')
  assert.deepEqual(errors, [], '页面不得出现未捕获脚本错误')
  console.log('空间结构树整行左键拖拽与表格顺序联动 e2e 通过')
} finally {
  await browser?.close()
  app.kill()
}
