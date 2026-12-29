import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 独立测试端口及模拟 API，测试结束关闭测试服务，不使用用户的开发服务。
// 原上传页已下线，图片/PDF 上传校验在项目总览内验证。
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
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready, '测试预览服务没有就绪')
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const user = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' }
  const project = {
    projectId: 'OFFICE-PROJECT-001', name: '图片识别测试项目',
    leader: { ...user, role: 'LEADER', permissions: ['READ', 'EDIT'] }, collaborators: [],
    floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
  }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }))
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  let mode = 'image'
  let analyzeRequests = 0
  let selectedPage = null
  let selectedModel = null
  let canvasRecord = null
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const respond = data => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, message: '成功', data }) })
    if (url.pathname === '/api/v1/office/projects') return respond([project])
    if (url.pathname === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (url.pathname.endsWith('/space-structure')) return respond({ projectId: 'OFFICE-PROJECT-001', revision: 0, floors: [] })
    if (url.pathname.endsWith('/canvas') && request.method() === 'GET') return respond(canvasRecord)
    if (url.pathname.endsWith('/canvas') && request.method() === 'PUT') {
      const payload = request.postDataJSON()
      canvasRecord = { ...payload, projectId: 'OFFICE-PROJECT-001', canvasVersion: String(payload.revision) }
      return respond(canvasRecord)
    }
    if (url.pathname.endsWith('/canvas/cart-transaction') && request.method() === 'PUT') {
      const { canvas, cart } = request.postDataJSON()
      assert.equal(canvas.expectedCanvasVersion, canvasRecord.canvasVersion)
      canvasRecord = { ...canvas, projectId: 'OFFICE-PROJECT-001', canvasVersion: String(canvas.revision), schemeToken: `canvas-${canvas.revision}` }
      return respond({ canvas: canvasRecord, cart })
    }
    if (url.pathname === '/api/v1/floor-plan/models') {
      return respond({ defaultModel: 'qwen4-max', models: ['qwen4-max', 'gemini-4-neon', 'gpt-6.2-sol'] })
    }
    if (url.pathname === '/api/v1/floor-plan/analyze') {
      analyzeRequests++
      const match = request.postDataBuffer().toString().match(/name="pageNumber"\r\n\r\n(\d+)/)
      selectedPage = match ? Number(match[1]) : null
      selectedModel = request.postDataBuffer().toString().match(/name="modelId"\r\n\r\n([^\r\n]+)/)?.[1] ?? null
      return respond({ analysisId: 'VISION-TEST', taskId: 'TASK-TEST' })
    }
    if (url.pathname === '/api/v1/floor-plan/VISION-TEST') {
      if (mode === 'error') return respond({ analysisId: 'VISION-TEST', status: 'failed', errorMessage: '尚未配置图片/PDF 识别密钥，请填写 RSDP_RENDER_OPENAI_API_KEY', rooms: [] })
      return respond({
        analysisId: 'VISION-TEST', status: 'awaiting_confirm', parseStatus: 'NEEDS_REVIEW', model: selectedModel, sourceName: mode === 'pdf' ? 'two-pages.pdf' : 'test-plan.png', inputMode: mode,
        previewUrl: `data:image/png;base64,${png.toString('base64')}`,
        unitResolution: { canonicalUnit: 'mm', confirmed: true, pageNumber: selectedPage, pageCount: mode === 'pdf' ? 3 : 1 },
        rooms: [{
          roomId: 'R1', roomType: 'MEETING_ROOM', label: '测试会议室', dimensionConfidence: 'high', geometrySource: 'ai_vision',
          polygon: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], widthMm: 4000, depthMm: 3000, areaM2: 12,
        }],
        qualityIssues: [],
      })
    }
    return respond(url.pathname.includes('/canvas') || url.pathname.endsWith('/OFFICE-PROJECT-001') ? null : [])
  })
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.getByTestId('project-bench-overview').waitFor()
  const upload = page.getByLabel('上传一张办公图纸', { exact: true })
  const uploadEntry = page.getByTestId('floor-drawing-upload-entry')
  const recognize = page.getByTestId('overview-recognize-drawing')
  const modelPicker = page.getByLabel('识别模型', { exact: true })
  const waitForUpload = () => page.waitForFunction(() => {
    const input = [...document.querySelectorAll('input[type="file"]')].find(element => element.getAttribute('aria-label') === '上传一张办公图纸')
    return input && !input.disabled
  })
  assert.equal(await upload.getAttribute('multiple'), null)
  assert.equal(await recognize.count(), 0, '未上传图纸时识别按钮隐藏')
  await upload.setInputFiles({ name: 'test-plan.png', mimeType: 'image/png', buffer: png })
  await waitForUpload()
  await uploadEntry.locator('[data-testid="floor-drawing-upload-background"]').waitFor()
  await page.waitForFunction(() => (document.querySelector('[data-testid="floor-drawing-upload-background"]')?.naturalWidth ?? 0) > 0)
  assert.equal(await uploadEntry.getAttribute('data-drawing-name'), 'test-plan.png', '按钮背景对应当前上传的图纸')
  assert.equal(await uploadEntry.getByTestId('overview-current-drawing-name').count(), 0, '有背景图片时按钮只显示背景图，不显示文件名')
  await page.waitForTimeout(1100)
  assert.equal(analyzeRequests, 0, '总览上传图纸后不自动识别')
  assert.equal(await recognize.isDisabled(), false, '上传可识别图纸后识别按钮可用')
  // 拖入多个文件必须整体拒绝，不能悄悄采用第一张或污染已存文件。
  const multipleDrop = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['first'], 'first.png', { type: 'image/png' }))
    data.items.add(new File(['second'], 'second.png', { type: 'image/png' }))
    return data
  })
  await page.getByRole('heading', { name: '空间规划', exact: true }).dispatchEvent('drop', { dataTransfer: multipleDrop })
  await page.getByRole('alert').filter({ hasText: '一次只能上传一张图纸' }).waitFor()
  assert.equal(await uploadEntry.getAttribute('data-drawing-name'), 'test-plan.png', '批量拖放被拒后保留原背景图纸')
  assert.equal(await page.getByText('first.png', { exact: true }).count(), 0)
  await upload.setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') })
  await waitForUpload()
  await page.getByRole('alert').filter({ hasText: '请选择 PDF' }).waitFor()
  assert.equal(await page.getByText('invalid.txt', { exact: true }).count(), 0)
  assert.deepEqual(await modelPicker.locator('option').allTextContents(), ['Qwen4-Max', 'Gemini 4 Neon', 'GPT-6.2 Sol'])
  assert.equal(await modelPicker.inputValue(), 'qwen4-max')
  await modelPicker.selectOption('gemini-4-neon')
  await recognize.click()
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.some(zone => zone.name === '测试会议室')
  })
  assert.equal(analyzeRequests, 1)
  assert.equal(selectedPage, 1, '图片识别默认使用第 1 页')
  assert.equal(selectedModel, 'gemini-4-neon')
  await page.getByText('本次识别 · Gemini 4 Neon').waitFor()
  await page.getByRole('button', { name: '选择空间 测试会议室', exact: true }).first().waitFor()
  assert.ok(await uploadEntry.getByTestId('floor-drawing-upload-background').isVisible(), '识别后总览上传按钮保留当前图纸背景图')

  mode = 'pdf'
  await upload.setInputFiles({ name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nUI-only-fixture') })
  await waitForUpload()
  await page.getByTestId('overview-current-drawing-name').getByText('two-pages.pdf', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('overview-current-drawing-name').getByText('test-plan.png', { exact: true }).count(), 0)
  assert.equal(await uploadEntry.getByTestId('floor-drawing-upload-background').count(), 0, '换成未识别 PDF 后不能残留旧图纸背景预览')
  assert.equal(await page.getByRole('alert').count(), 0)
  const persistedNames = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('rsdp-office-files')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      if (!db.objectStoreNames.contains('floorFiles')) { db.close(); resolve([]); return }
      const request = db.transaction('floorFiles', 'readonly').objectStore('floorFiles').getAll()
      request.onsuccess = () => {
        resolve(request.result.filter(record => record.storageScope === 'MOCK-USER' && record.floorId === 'OFFICE-PROJECT-001').map(record => record.name))
        db.close()
      }
      request.onerror = () => { reject(request.error); db.close() }
    }
  }))
  assert.deepEqual(persistedNames, ['two-pages.pdf'])
  // 刷新后仍然只有当前文件，且能从 IndexedDB 恢复二进制继续识别。
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByTestId('overview-current-drawing-name').getByText('two-pages.pdf', { exact: true }).waitFor()
  assert.equal(await page.getByText('test-plan.png', { exact: true }).count(), 0)
  const pdfPage = page.getByLabel('two-pages.pdf 识别页码')
  await pdfPage.fill('2')
  await modelPicker.selectOption('gpt-6.2-sol')
  const overwriteDialog = page.getByTestId('overwrite-zones-dialog')
  await recognize.click()
  await overwriteDialog.waitFor()
  assert.equal(await modelPicker.isDisabled(), true)
  assert.match(await overwriteDialog.innerText(), /当前画布上已有空间，是否替换本楼层的画布空间和待画空间/)
  assert.equal(analyzeRequests, 1, '已有空间时确认覆盖前不得开始新的识别')
  await page.getByTestId('overwrite-zones-cancel').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  assert.equal(analyzeRequests, 1, '取消覆盖不启动识别')
  assert.equal(selectedPage, 1, '取消覆盖不发送新页码')
  assert.ok(await page.getByRole('button', { name: '选择空间 测试会议室', exact: true }).first().isVisible(), '取消覆盖保留已有空间')

  mode = 'error'
  await recognize.click()
  await overwriteDialog.waitFor()
  await page.getByTestId('overwrite-zones-confirm').click()
  await overwriteDialog.waitFor({ state: 'hidden' })
  await page.getByRole('alert').filter({ hasText: /尚未配置图片\/PDF 识别密钥/ }).waitFor()
  assert.equal(selectedPage, 2, '确认覆盖后按选择页码识别')
  assert.equal(selectedModel, 'gpt-6.2-sol')
  assert.equal(analyzeRequests, 2)
  assert.ok(await page.getByRole('button', { name: '选择空间 测试会议室', exact: true }).first().isVisible(), '识别失败不清空已有空间')
  await upload.setInputFiles({ name: 'native-cad.dxf', mimeType: 'application/dxf', buffer: Buffer.from('CAD fixture') })
  await waitForUpload()
  await page.getByTestId('overview-current-drawing-name').getByText('native-cad.dxf', { exact: true }).waitFor()
  assert.equal(await modelPicker.count(), 0, 'CAD 文件不显示视觉模型选择')
  assert.deepEqual(errors, [])
  console.log('项目总览图片/PDF 上传验证通过：单图选择、批量拖放拒绝、格式校验、换图/刷新、单文件持久化及识别预览/选页/失败反馈。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) {
      const exited = once(app, 'exit')
      app.kill('SIGTERM')
      await exited
    }
  }
}
