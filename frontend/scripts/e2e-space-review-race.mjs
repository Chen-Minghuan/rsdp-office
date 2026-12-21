import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 一键复核异步回归：独立端口 + 模拟 API，响应延迟期间通过真实画区入口继续编辑。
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
try {
  let up = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { up = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(up, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })

  const projectId = 'RACE-FLOOR'
  const project = { projectId, name: '复核竞态', leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] }, floors: [{ projectId, floorId: projectId, name: '1F' }] }
  let saveGate = null
  let reviewGate = null
  let submitted = null
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', role: 'USER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return respond([project])
    if (request.method() === 'PUT' && path.endsWith('/canvas')) {
      if (saveGate) {
        submitted = request.postDataJSON()
        const gate = saveGate
        saveGate = null
        await gate
      }
      return respond(null)
    }
    if (request.method() === 'PUT' && path.endsWith('/canvas/cart-transaction')) {
      const body = request.postDataJSON()
      return respond({
        canvas: { ...body.canvas, projectId, schemeToken: body.canvas.schemeToken ?? 'tok' },
        cart: body.cart ?? [],
      })
    }
    if (path.endsWith('/spaces/review-confirm-all')) {
      const snapshot = submitted
      if (reviewGate) await reviewGate
      const zones = snapshot.objects.filter(item => item.kind === 'zone')
      const confirmed = zones.length === 1
        ? [{ spaceId: zones[0].id, status: 'CONFIRMED', confirmedCanvasRevision: snapshot.revision }] : []
      const failed = zones.length > 1
        ? zones.map(zone => ({ spaceId: zone.id, spaceName: zone.name, reason: '边界重叠，请复核' })) : []
      return respond({ canvasRevision: snapshot.revision + 1, confirmed, alreadyConfirmed: [], failed })
    }
    if (path.endsWith('/canvas')) return respond(null)
    if (path.endsWith('/budgets')) return respond({})
    return respond([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${baseUrl}/canvas?floorId=${projectId}`, { waitUntil: 'networkidle' })
  const canvas = page.getByRole('img', { name: '空间核对画布', exact: true })
  await canvas.waitFor()
  const spaceRows = page.locator('.review-rooms .review-room-item')
  const draw = async (left, top, right, bottom) => {
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + box.width * left, box.y + box.height * top)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * right, box.y + box.height * bottom, { steps: 5 })
    await page.mouse.up()
  }
  await page.getByRole('button', { name: '开始画空间', exact: true }).click()
  await draw(0.3, 0.25, 0.6, 0.6)
  assert.equal(await spaceRows.count(), 1)

  // 保存响应等待期间继续编辑，确认请求仍须使用保存时的修订号。
  let releaseSave, releaseReview
  saveGate = new Promise(resolve => { releaseSave = resolve })
  reviewGate = new Promise(resolve => { releaseReview = resolve })
  const saveStarted = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/canvas'))
  await page.getByTestId('confirm-all-review').click()
  await saveStarted
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  await draw(0.4, 0.35, 0.7, 0.7)
  assert.equal(await spaceRows.count(), 2)
  const reviewStarted = page.waitForRequest(request => request.url().endsWith('/spaces/review-confirm-all'))
  releaseSave()
  const reviewRequest = await reviewStarted
  assert.equal(reviewRequest.postDataJSON().baseCanvasRevision, submitted.revision, '确认必须使用保存的送审版本，不能取等待期间的新修订号')
  releaseReview()
  const toast = page.locator('.review-toast')
  await toast.filter({ hasText: '画布已有后续编辑，请重新复核' }).waitFor()
  assert.equal(await toast.innerText(), '送审版本：已确认 1 个空间复核；画布已有后续编辑，请重新复核')
  const statuses = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.map(zone => zone.reviewConfirmation?.status))
  assert.ok(statuses.every(status => status !== 'CONFIRMED'), '旧版确认凭据不得回填到后续编辑的画布')

  // 第二轮仅返回失败，验证等待期间新画空间不混入本次两空间的失败名单。
  submitted = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, revision: store.canvasRevision }))
  })
  reviewGate = new Promise(resolve => { releaseReview = resolve })
  const nextReview = page.waitForRequest(request => request.url().endsWith('/spaces/review-confirm-all'))
  await page.getByTestId('confirm-all-review').click()
  await nextReview
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  await draw(0.45, 0.4, 0.75, 0.75)
  releaseReview()
  await toast.filter({ hasText: '画布已有后续编辑，请重新复核' }).waitFor()
  const message = await toast.innerText()
  assert.match(message, /2 个无法确认/)
  assert.doesNotMatch(message, /3 个无法确认|手动空间 3/)
  // 原始复现：仅一个合法空间，复核请求已到达后再新增重叠空间。
  const extraNames = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.slice(1).map(zone => zone.name))
  await page.locator('.review-rooms').getByTestId('batch-space-toggle').click()
  for (const name of extraNames) await page.locator('.review-rooms').getByLabel(`批量选择 ${name}`, { exact: true }).check()
  await page.locator('.review-rooms').getByTestId('batch-delete-spaces').click()
  await page.waitForFunction(count => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zones.length === count, 1)
  await page.locator('.review-rooms').getByTestId('batch-space-toggle').click()
  submitted = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, revision: store.canvasRevision }))
  })
  reviewGate = new Promise(resolve => { releaseReview = resolve })
  const finalReview = page.waitForRequest(request => request.url().endsWith('/spaces/review-confirm-all'))
  await page.getByTestId('confirm-all-review').click()
  await finalReview
  await page.getByRole('button', { name: '新建房间', exact: true }).click()
  await page.getByTestId('sketch-shape-rect').click()
  await draw(0.4, 0.35, 0.7, 0.7)
  releaseReview()
  await toast.filter({ hasText: '送审版本：已确认 1 个空间复核' }).waitFor()
  assert.equal(await toast.innerText(), '送审版本：已确认 1 个空间复核；画布已有后续编辑，请重新复核')
  assert.deepEqual(errors, [])

  // 当前修订复核失败时居中显示，短消息的顶部覆盖层不改变画布坐标。
  submitted = await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return JSON.parse(JSON.stringify({ objects: store.objects, revision: store.canvasRevision }))
  })
  reviewGate = null
  const canvasBeforeFailure = await canvas.boundingBox()
  await page.getByTestId('confirm-all-review').click()
  const reviewFailure = page.locator('.review-canvas .notify-host--canvas-center .review-toast')
  await reviewFailure.getByText(/2 个无法确认/).waitFor()
  assert.equal(await reviewFailure.getAttribute('role'), 'alert')
  assert.equal(await reviewFailure.getByRole('button').count(), 0)
  assert.deepEqual(await canvas.boundingBox(), canvasBeforeFailure, '错误提示不得改变画布位置或尺寸')

  // 一层自动保存阻塞队列，排入人工复核后切到二层。二层画布不得提交给一层。
  const switchingContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const firstFloor = 'REVIEW-FLOOR-A', secondFloor = 'REVIEW-FLOOR-B'
  const floorProject = { ...project, projectId: firstFloor, floors: [
    { projectId: firstFloor, floorId: firstFloor, name: '1F' },
    { projectId: firstFloor, floorId: secondFloor, name: '2F' },
  ] }
  const floorCanvas = (id, name, revision) => ({
    mode: 'overview', revision, schemeToken: null, files: [],
    objects: [{ id, name, kind: 'zone', x: 0, y: 0, w: 4000, h: 3000, tone: 'blue', zoneType: 'MEETING_ROOM',
      polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], reviewUnit: 'mm' }],
  })
  const floorCanvases = new Map([[firstFloor, floorCanvas('ROOM-A', '一层会议室', 3)], [secondFloor, floorCanvas('ROOM-B', '二层会议室', 30)]])
  const writes = []
  const reviewedFloors = []
  let holdNextFirstFloorSave = false
  let singleReviewGate
  let releaseBackgroundSave
  const saveDelay = new Promise(resolve => { releaseBackgroundSave = resolve })
  await switchingContext.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', role: 'USER' } } }))
  await switchingContext.route('**/api/v1/**', async route => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (pathname === '/api/v1/office/projects') return respond([floorProject])
    const targetFloor = pathname.split('/').find(segment => floorCanvases.has(segment))
    if (targetFloor && pathname.endsWith('/canvas')) {
      if (request.method() === 'PUT') {
        const body = request.postDataJSON()
        writes.push({ targetFloor, objects: body.objects })
        if (targetFloor === firstFloor && holdNextFirstFloorSave) {
          holdNextFirstFloorSave = false
          await saveDelay
        }
        if (body.revision >= floorCanvases.get(targetFloor).revision) floorCanvases.set(targetFloor, body)
      }
      return respond(floorCanvases.get(targetFloor))
    }
    if (targetFloor === secondFloor && pathname.endsWith('/spaces/ROOM-B/review-confirm')) {
      await singleReviewGate
      const { baseCanvasRevision, confirmSource } = request.postDataJSON()
      return respond({ spaceId: 'ROOM-B', status: 'CONFIRMED', confirmSource,
        canvasRevision: baseCanvasRevision + 1, confirmedCanvasRevision: baseCanvasRevision })
    }
    if (targetFloor && pathname.endsWith('/spaces/review-confirm-all')) {
      reviewedFloors.push(targetFloor)
      const { revision, objects } = floorCanvases.get(targetFloor)
      const { confirmSource } = request.postDataJSON()
      return respond({ canvasRevision: revision + 1, alreadyConfirmed: [], failed: [], confirmed: objects.map(zone => ({
        spaceId: zone.id, status: 'CONFIRMED', confirmSource, confirmedCanvasRevision: revision,
      })) })
    }
    if (pathname.endsWith('/space-structure')) {
      return respond({
        projectId: firstFloor,
        floors: [firstFloor, secondFloor].map((floorId, index) => ({
          floorId,
          floorName: floorProject.floors[index].name,
          zones: [],
          ungroupedSpaces: floorCanvases.get(floorId).objects.map(zone => ({
            spaceId: null, name: zone.name, canvasZoneId: zone.id,
          })),
        })),
      })
    }
    if (pathname.endsWith('/budgets')) return respond({})
    return respond([])
  })
  const switchingPage = await switchingContext.newPage()
  await switchingPage.goto(`${baseUrl}/canvas?floorId=${firstFloor}`, { waitUntil: 'networkidle' })
  await switchingPage.locator('.review-rooms').getByRole('button', { name: '选择空间 一层会议室', exact: true }).waitFor()
  const backgroundSave = switchingPage.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith(`/projects/${firstFloor}/canvas`)
    && request.postDataJSON().objects.some(item => item.name === '一层会议室改名'))
  holdNextFirstFloorSave = true
  await switchingPage.locator('.review-rooms .review-room-name').click()
  const floorRename = switchingPage.locator('.review-room-rename-form input')
  await floorRename.fill('一层会议室改名')
  await floorRename.press('Enter')
  await backgroundSave
  await switchingPage.getByTestId('confirm-all-review').click()
  const secondFloorLoaded = (timeout = 30_000) => switchingPage.waitForFunction(({ secondFloor }) => {
    const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
    const office = stores.get('office')
    return stores.get('workspace').currentFloorId === secondFloor && office.workspaceId === secondFloor
      && office.initialized && office.zones.some(zone => zone.id === 'ROOM-B')
  }, { secondFloor }, { timeout })
  await switchingPage.getByRole('button', { name: '2F', exact: true }).click()
  await switchingPage.locator('.spatial-section').getByRole('button', { name: '选择空间 二层会议室', exact: true }).click()
  // 有些实现会等一层保存完成才切到二层。两种切换顺序都检验最终写入的归属。
  try { await secondFloorLoaded(1500) } catch (error) {
    if (error.name !== 'TimeoutError') throw error
  } finally {
    releaseBackgroundSave()
  }
  await secondFloorLoaded()
  await switchingPage.evaluate(floorId => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').waitForFloorSync(floorId), firstFloor)
  assert.ok(writes.some(write => write.targetFloor === firstFloor && write.objects.some(item => item.name === '一层会议室改名')), '保留切换前的一层编辑')
  assert.ok(writes.filter(write => write.targetFloor === firstFloor).every(write => write.objects.some(item => item.id === 'ROOM-A') && write.objects.every(item => item.id !== 'ROOM-B')), '一层保存请求只能提交一层画布')
  assert.equal(reviewedFloors.includes(firstFloor), false, '离开楼层后取消还未送审的复核请求')
  // 单个复核已经送审，从真实空间结构树切回一层，待二层回执返回后才允许画布切换完成。
  let releaseSingleReview
  singleReviewGate = new Promise(resolve => { releaseSingleReview = resolve })
  const singleReviewStarted = switchingPage.waitForRequest(request => request.url().endsWith(`/floors/${secondFloor}/spaces/ROOM-B/review-confirm`))
  await switchingPage.getByTestId('confirm-review-ROOM-B').click()
  await singleReviewStarted
  await switchingPage.locator('.spatial-section').getByRole('button', { name: '选择空间 一层会议室改名', exact: true }).click()
  try {
    await switchingPage.waitForFunction(({ firstFloor, secondFloor }) => {
      const stores = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s
      return stores.get('workspace').currentFloorId === firstFloor && stores.get('office').workspaceId === secondFloor
    }, { firstFloor, secondFloor })
  } finally {
    releaseSingleReview()
  }
  await switchingPage.locator('.review-rooms').getByRole('button', { name: '选择空间 一层会议室改名', exact: true }).waitFor()
  const sourceSave = writes.findLast(write => write.targetFloor === secondFloor)
  assert.ok(sourceSave?.objects.some(item => item.id === 'ROOM-B' && item.reviewConfirmation?.status !== 'CONFIRMED'),
    '切层已开始后不得把迟到的二层凭据合入离开前的保存')
  assert.equal(await switchingPage.locator('.review-toast').count(), 0, '切到一层后不得显示二层成功提示')
  await switchingContext.close()
  console.log('复核异步 UI 回归通过：送审修订固定、旧凭据不覆盖、现版本失败居中提示、真实切楼忽略旧回执。API 为模拟。')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
