import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 楼层参考图上传交互 UI 回归：独立端口 + 模拟 API。
// 覆盖：项目工作台上传→保存→刷新恢复；上传及保存期间禁止交错编辑；连续编辑后重读保留最后一次结果；
// 保存失败显示 role=alert 且恢复后消失；只读成员不显示上传入口；
// 空间设计左侧栏参考图区块：三块均分、缩略图切换大图与滚轮滚动、补传、铅笔删除状态、只读权限、保存失败。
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
  const projectId = 'OPRJ-REF'
  const floorId = 'OFLR-REF'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  // authEnabled 在构建产物中恒为 true，USER 角色走项目成员权限分支（DEALER 会短路）
  const authUser = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' }
  const project = { projectId, name: '参考图项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [],
    floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }] }
  let uploadCount = 0
  let referencesPutCount = 0
  let uploadGate = null
  let putFail = false
  let putGate = null
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: authUser } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code, message, data }) })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/images/upload' && request.method() === 'POST') {
      uploadCount += 1
      if (uploadGate) { const gate = uploadGate; uploadGate = null; await gate }
      return respond([`/uploads/images/e2e-${uploadCount}.png`])
    }
    if (path === `/api/v1/office/projects/${projectId}/floors/${floorId}/references` && request.method() === 'PUT') {
      referencesPutCount += 1
      const body = request.postDataJSON()
      if (putGate) { const gate = putGate; putGate = null; await gate }
      if (putFail) return respond(null, 500, '保存失败')
      project.floors[0].referenceImages = body.referenceImages
      return respond({ ...project.floors[0] })
    }
    return respond(path.endsWith('/canvas') ? null : [])
  })
  await context.route('**/uploads/images/*.png', route => route.fulfill({ contentType: 'image/png', body: png }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const benchUrl = `${baseUrl}/workspace/project-bench?view=overview&floorId=${floorId}`
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  // 组件根 testid 可能被父级 fallthrough 覆盖，两种取值都接受，再按标题过滤出楼层编辑器
  const editor = page.locator('section[data-testid="reference-images-editor"], section[data-testid="floor-reference-editor"]')
    .filter({ hasText: '楼层参考图' })
  await editor.waitFor()
  // 空状态：参考图编辑器撑满右侧栏，上传按钮在剩余高度内纵向居中。
  const referencePanel = page.locator('.floor-reference-panel')
  assert.ok(await editor.evaluate(element => element.classList.contains('floor-reference-editor-empty')), '空列表编辑器带空状态类名')
  const emptyLayout = await page.evaluate(() => {
    const panel = document.querySelector('.floor-reference-panel')
    const editorElement = panel?.querySelector('.floor-reference-editor')
    const uploadButton = editorElement?.querySelector('[data-testid="upload-reference-image"]')
    if (!panel || !editorElement || !uploadButton) return null
    const panelRect = panel.getBoundingClientRect()
    const editorRect = editorElement.getBoundingClientRect()
    const buttonRect = uploadButton.getBoundingClientRect()
    const header = editorElement.querySelector('h3')?.getBoundingClientRect()
    return {
      panelDisplay: getComputedStyle(panel).display,
      panelDirection: getComputedStyle(panel).flexDirection,
      editorFlexGrow: getComputedStyle(editorElement).flexGrow,
      panelHeight: panelRect.height, editorHeight: editorRect.height,
      headerBottom: header?.bottom ?? null,
      buttonCenter: buttonRect.top + buttonRect.height / 2,
      editorCenter: editorRect.top + editorRect.height / 2,
    }
  })
  assert.ok(emptyLayout, '空状态存在参考图面板与上传按钮')
  assert.equal(emptyLayout.panelDisplay, 'flex', '参考图面板为纵向弹性布局')
  assert.equal(emptyLayout.panelDirection, 'column')
  assert.equal(emptyLayout.editorFlexGrow, '1', '参考图编辑器撑满右侧栏剩余高度')
  assert.ok(Math.abs(emptyLayout.panelHeight - emptyLayout.editorHeight) <= 2, `空状态编辑器高度应与面板一致，实际 ${emptyLayout.editorHeight}/${emptyLayout.panelHeight}`)
  assert.ok(emptyLayout.headerBottom !== null && emptyLayout.buttonCenter > emptyLayout.headerBottom, '上传按钮位于标题下方')
  assert.ok(Math.abs(emptyLayout.buttonCenter - emptyLayout.editorCenter) < 40, `空状态上传按钮应纵向居中，偏差 ${emptyLayout.buttonCenter - emptyLayout.editorCenter}`)
  assert.equal(await referencePanel.count(), 1)
  const names = () => editor.locator('[data-testid="reference-image-names"]')
  const uploadInput = editor.locator('input[type="file"]')
  const isReferencesPut = request => request.method() === 'PUT' && request.url().includes('/references')

  // 场景 1：上传 → PUT 保存（url 用上传返回的相对路径，name 取去扩展名的文件名）→ 刷新后从接口恢复
  const firstPut = page.waitForRequest(isReferencesPut)
  await uploadInput.setInputFiles({ name: '风格.png', mimeType: 'image/png', buffer: png })
  const putBody = (await firstPut).postDataJSON()
  assert.equal(putBody.referenceImages.length, 1, '首次保存只含新上传的一张')
  assert.equal(putBody.referenceImages[0].url, '/uploads/images/e2e-1.png', '保存应使用上传接口返回的地址')
  assert.equal(putBody.referenceImages[0].name, '风格', '名称应取去扩展名的文件名')
  await names().getByText('风格', { exact: true }).waitFor()
  const referenceCard = editor.getByRole('button', { name: '放大风格', exact: true })
  await referenceCard.click()
  const referenceLightbox = page.getByRole('dialog', { name: '风格放大预览', exact: true })
  await referenceLightbox.waitFor()
  await page.keyboard.press('Escape')
  await referenceLightbox.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '放大风格',
    '关闭参考图放大预览后焦点应回到参考图卡片')
  await page.reload({ waitUntil: 'networkidle' })
  await names().getByText('风格', { exact: true }).waitFor()

  // 场景 2：上传 B 期间不能删除 A；保存 B 期间也不能再次编辑，刷新后 A/B 都保留。
  let releaseUpload
  uploadGate = new Promise(resolve => { releaseUpload = resolve })
  let releaseHeldPut
  putGate = new Promise(resolve => { releaseHeldPut = resolve })
  const putCountBeforeUpload = referencesPutCount
  const uploadStarted = page.waitForRequest(request => request.url().includes('/images/upload'))
  await uploadInput.setInputFiles({ name: '新增图B.png', mimeType: 'image/png', buffer: png })
  await uploadStarted
  const removeButton = editor.getByTestId('remove-reference-image').first()
  assert.equal(await removeButton.isDisabled(), true, '上传期间不得删除已有图片')
  assert.equal(await editor.getByTestId('upload-reference-image').isDisabled(), true, '上传期间不得再次上传')
  // 原生 click 不触发 disabled 按钮，不能在上传结果回来前提交删除保存。
  await removeButton.evaluate(button => button.click())
  assert.equal(referencesPutCount, putCountBeforeUpload)
  const uploadFinished = page.waitForResponse(response => response.url().includes('/images/upload'))
  const heldPut = page.waitForRequest(isReferencesPut)
  releaseUpload()
  await uploadFinished
  const pendingBody = (await heldPut).postDataJSON()
  assert.deepEqual(pendingBody.referenceImages.map(image => image.name), ['风格', '新增图B'])
  await page.getByText('正在保存…', { exact: true }).waitFor()
  assert.equal(await editor.getByTestId('upload-reference-image').count(), 0, '保存期间隐藏上传入口')
  assert.equal(await editor.getByTestId('remove-reference-image').count(), 0, '保存期间隐藏删除入口')
  const savedPut = page.waitForResponse(response => isReferencesPut(response.request()))
  releaseHeldPut()
  await savedPut
  await names().getByText('新增图B', { exact: true }).waitFor()
  await uploadInput.setInputFiles({ name: '后续图C.png', mimeType: 'image/png', buffer: png })
  await names().getByText('后续图C', { exact: true }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual(await names().locator('li > span').allTextContents(), ['风格', '新增图B', '后续图C'])
  // 上传结束后删除恢复可用，删除保存也必须能刷新回读。
  await editor.getByTestId('remove-reference-image').first().click()
  await names().getByText('风格', { exact: true }).waitFor({ state: 'detached' })
  await page.reload({ waitUntil: 'networkidle' })
  assert.deepEqual(await names().locator('li > span').allTextContents(), ['新增图B', '后续图C'])

  // 场景 3：保存失败显示 role=alert，恢复后再次保存成功且提示消失
  putFail = true
  await uploadInput.setInputFiles({ name: '失败.png', mimeType: 'image/png', buffer: png })
  const alert = page.locator('p[role="alert"]', { hasText: '保存失败' })
  await alert.waitFor()
  putFail = false
  await uploadInput.setInputFiles({ name: '恢复.png', mimeType: 'image/png', buffer: png })
  await names().getByText('恢复', { exact: true }).waitFor()
  assert.equal(await alert.count(), 0, '保存成功后错误提示应消失')

  // 场景 4：只读成员（协作者仅 READ）不显示上传入口，列表仍可见；恢复 EDIT 后入口回来
  project.leader = { userId: 'OTHER-USER', username: 'leader', displayName: '负责人', role: 'LEADER', permissions: ['READ', 'EDIT'] }
  project.collaborators = [{ userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'COLLABORATOR', permissions: ['READ'] }]
  await page.reload({ waitUntil: 'networkidle' })
  await names().getByText('恢复', { exact: true }).waitFor()
  assert.equal(await editor.locator('[data-testid="upload-reference-image"]').count(), 0, '只读成员不得显示上传入口')
  project.leader = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }
  project.collaborators = []
  await page.reload({ waitUntil: 'networkidle' })
  await editor.locator('[data-testid="upload-reference-image"]').waitFor()

  // 场景 5：空间设计左侧栏「参考图」区块（画布工具栏入口已移除）
  project.floors[0].referenceImages = Array.from({ length: 6 }, (_, index) => ({
    url: `/uploads/images/pop-${index + 1}.png`, name: `参考图${index + 1}`,
  }))
  await page.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    state.objects = [
      { id: 'Z1', kind: 'zone', name: '开放办公区', x: 0, y: 0, w: 6000, h: 4000, zoneType: 'OPEN_OFFICE', tone: 'blue', reviewUnit: 'mm', confirmed: true, reviewConfirmation: { status: 'CONFIRMED' },
        polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], obstacles: [], facilities: [] },
    ]
    state.cart = []
    state.canvasRevision = 1; state.canvasMode = 'overview'; state.designZoneId = null
    state.floorPlan = null; state.spaceTemplate = null
    localStorage.setItem(key, JSON.stringify(state))
  }, `rsdp-office-v01:${authUser.userId}:${floorId}`)
  await page.goto(`${baseUrl}/canvas?floorId=${floorId}&mode=design&zoneId=Z1`, { waitUntil: 'networkidle' })

  assert.equal(await page.locator('[data-testid="toolbar-floor-references"]').count(), 0, '画布工具栏不再保留参考图入口')
  assert.equal(await page.locator('[data-testid="floor-reference-popover"]').count(), 0, '画布工具栏不再保留参考图弹层')

  const sidebar = page.getByTestId('app-sidebar')
  const referencesSection = sidebar.getByTestId('floor-references-section')
  const treeSection = sidebar.getByTestId('spatial-structure-tree')
  const requirementsSection = sidebar.getByTestId('project-requirements-section')
  await referencesSection.waitFor()
  assert.equal(await sidebar.getByTestId('sidebar-split-handle').count(), 0, '空间设计侧栏三块均分，不显示拖拽分隔条')
  const [treeBox, refBox, reqBox] = await Promise.all([treeSection.boundingBox(), referencesSection.boundingBox(), requirementsSection.boundingBox()])
  assert.ok(treeBox && refBox && reqBox)
  assert.ok(treeBox.y < refBox.y && refBox.y < reqBox.y, '侧栏顺序为空间结构树、参考图、项目需求')
  assert.ok(Math.abs(treeBox.height - refBox.height) <= 4 && Math.abs(refBox.height - reqBox.height) <= 4, '三块高度均分')
  assert.equal((await referencesSection.locator('.bar-title').textContent()).trim(), '参考图', '标题栏显示参考图')

  const previewImage = referencesSection.getByTestId('floor-reference-preview-image')
  const thumbs = referencesSection.getByTestId('floor-reference-thumbs')
  const thumbItems = () => referencesSection.locator('[data-testid^="floor-reference-thumb-"]')
  const deleteButtons = () => referencesSection.getByTestId('sidebar-remove-reference')
  await previewImage.waitFor()
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="floor-reference-preview-image"]')
    return image && image.complete && image.naturalWidth > 0
  })
  assert.match(await previewImage.getAttribute('src'), /\/pop-1\.png$/, '大预览默认显示第一张参考图')
  assert.equal(await previewImage.evaluate(image => getComputedStyle(image).objectFit), 'contain', '大图应完整等比显示')
  assert.equal(await thumbItems().count(), 6, '缩略图区列出当前楼层全部参考图')

  // 点击缩略图切换大预览
  await referencesSection.getByTestId('floor-reference-thumb-1').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="floor-reference-preview-image"]')?.getAttribute('src')?.endsWith('/pop-2.png'))
  assert.equal(await referencesSection.getByTestId('floor-reference-thumb-1').getAttribute('aria-pressed'), 'true')
  assert.equal(await referencesSection.getByTestId('floor-reference-thumb-0').getAttribute('aria-pressed'), 'false')

  // 大预览滚轮缩放：默认适配显示，最小不低于默认大小，最大 3 倍，以鼠标位置为中心并可拖动查看
  const preview = referencesSection.getByTestId('floor-reference-preview')
  const previewBox = await preview.boundingBox()
  assert.ok(previewBox)
  const previewCenterX = previewBox.x + previewBox.width / 2
  const previewCenterY = previewBox.y + previewBox.height / 2
  const previewTransform = () => previewImage.evaluate(image => {
    const transform = getComputedStyle(image).transform
    if (transform === 'none') return { scale: 1, x: 0, y: 0 }
    const matrix = new DOMMatrixReadOnly(transform)
    return { scale: matrix.a, x: matrix.e, y: matrix.f }
  })
  const initialTransform = await previewTransform()
  assert.ok(Math.abs(initialTransform.scale - 1) < 0.001 && Math.abs(initialTransform.x) < 0.001 && Math.abs(initialTransform.y) < 0.001, '大预览默认按适配比例显示')
  await page.mouse.move(previewCenterX, previewCenterY - 20)
  await page.mouse.wheel(0, -300)
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="floor-reference-preview-image"]')
    return new DOMMatrixReadOnly(getComputedStyle(image).transform).a > 1.05
  })
  const zoomedTransform = await previewTransform()
  assert.ok(zoomedTransform.scale > 1 && zoomedTransform.scale < 3, '滚轮向上应放大参考图')
  assert.ok(zoomedTransform.y > 0, '应以鼠标位置为中心放大')
  for (let index = 0; index < 8; index++) await page.mouse.wheel(0, 500)
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="floor-reference-preview-image"]')
    const matrix = new DOMMatrixReadOnly(getComputedStyle(image).transform)
    return Math.abs(matrix.a - 1) < 0.001 && Math.abs(matrix.e) < 0.001 && Math.abs(matrix.f) < 0.001
  })
  await page.mouse.move(previewCenterX, previewCenterY)
  for (let index = 0; index < 12; index++) await page.mouse.wheel(0, -500)
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="floor-reference-preview-image"]')
    return Math.abs(new DOMMatrixReadOnly(getComputedStyle(image).transform).a - 3) < 0.001
  })
  const maxZoomTransform = await previewTransform()
  assert.ok(maxZoomTransform.scale <= 3.001, '放大倍数最高 3 倍')
  await page.mouse.move(previewCenterX, previewCenterY)
  await page.mouse.down()
  await page.mouse.move(previewCenterX + 18, previewCenterY + 12, { steps: 4 })
  await page.mouse.up()
  const draggedTransform = await previewTransform()
  assert.ok(draggedTransform.x > 5 && draggedTransform.y > 5, '放大后拖动应能查看其它区域')
  await referencesSection.getByTestId('floor-reference-thumb-0').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="floor-reference-preview-image"]')?.getAttribute('src')?.endsWith('/pop-1.png'))
  const resetTransform = await previewTransform()
  assert.ok(Math.abs(resetTransform.scale - 1) < 0.001 && Math.abs(resetTransform.x) < 0.001 && Math.abs(resetTransform.y) < 0.001, '切换参考图后应恢复默认大小')
  await referencesSection.getByTestId('floor-reference-thumb-1').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="floor-reference-preview-image"]')?.getAttribute('src')?.endsWith('/pop-2.png'))

  // 缩略图区域内部可滚动，悬停滚轮即可下滑
  const scrollInfo = await thumbs.evaluate(element => ({
    scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, overflowY: getComputedStyle(element).overflowY,
  }))
  assert.ok(scrollInfo.scrollHeight > scrollInfo.clientHeight, '缩略图超出区域应形成滚动区')
  assert.ok(['auto', 'scroll'].includes(scrollInfo.overflowY), '缩略图区应使用纵向滚动')
  const thumbsBox = await thumbs.boundingBox()
  await page.mouse.move(thumbsBox.x + thumbsBox.width / 2, thumbsBox.y + thumbsBox.height / 2)
  await page.mouse.wheel(0, 120)
  await page.waitForFunction(() => (document.querySelector('[data-testid="floor-reference-thumbs"]')?.scrollTop ?? 0) > 0)
  assert.ok(await thumbs.evaluate(element => element.scrollTop) > 0, '悬停缩略图区滚轮应能向下滚动')
  await thumbs.evaluate(element => { element.scrollTop = 0 })

  // 左侧栏补传参考图：保存到当前楼层
  const sidebarUploadInput = referencesSection.locator('input[type="file"]')
  const sidebarUploadButton = referencesSection.getByTestId('sidebar-upload-reference')
  const expectedUploadUrl = `/uploads/images/e2e-${uploadCount + 1}.png`
  const uploadPut = page.waitForRequest(isReferencesPut)
  await sidebarUploadInput.setInputFiles({ name: '侧栏参考.png', mimeType: 'image/png', buffer: png })
  const uploadBody = (await uploadPut).postDataJSON()
  assert.equal(uploadBody.referenceImages.length, 7, '补传后保存全部 7 张参考图')
  assert.deepEqual(uploadBody.referenceImages[6], { url: expectedUploadUrl, name: '侧栏参考' }, '新补传的参考图追加到末尾并取去扩展名的文件名')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="floor-reference-thumbs"] [data-testid^="floor-reference-thumb-"]').length === 7)
  assert.equal(await sidebarUploadButton.isDisabled(), false, '上传保存完成后可继续操作')

  // 铅笔进入删除状态：每张缩略图显示删除按钮，点一下删除并保存，再点铅笔退出
  assert.equal(await deleteButtons().count(), 0, '默认不显示删除按钮')
  const toggleDelete = referencesSection.getByTestId('sidebar-toggle-reference-delete')
  await toggleDelete.click()
  assert.equal(await deleteButtons().count(), 7, '进入删除状态后每张缩略图显示删除按钮')
  assert.equal(await toggleDelete.getAttribute('aria-pressed'), 'true')
  const deletePut = page.waitForRequest(isReferencesPut)
  await deleteButtons().first().click()
  const deleteBody = (await deletePut).postDataJSON()
  assert.equal(deleteBody.referenceImages.length, 6, '删除一张后保存剩余 6 张')
  assert.equal(deleteBody.referenceImages.some(image => image.url.endsWith('/pop-1.png')), false, '删除的图片不再随保存提交')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="floor-reference-thumbs"] [data-testid^="floor-reference-thumb-"]').length === 6)
  assert.equal(await deleteButtons().count(), 6, '删除后保持删除状态')
  await toggleDelete.click()
  assert.equal(await deleteButtons().count(), 0, '再次点击铅笔退出删除状态')
  assert.equal(await toggleDelete.getAttribute('aria-pressed'), 'false')

  // 左侧栏保存失败显示 alert，列表保留；恢复后再次上传成功提示消失
  putFail = true
  await toggleDelete.click()
  const failedPut = page.waitForResponse(response => isReferencesPut(response.request()))
  await deleteButtons().first().click()
  await failedPut
  const sidebarAlert = referencesSection.locator('[role="alert"]', { hasText: '保存失败' })
  await sidebarAlert.waitFor()
  assert.equal(await thumbItems().count(), 6, '保存失败后保留原参考图列表')
  putFail = false
  const retryPut = page.waitForResponse(response => isReferencesPut(response.request()))
  await sidebarUploadInput.setInputFiles({ name: '恢复侧栏.png', mimeType: 'image/png', buffer: png })
  await retryPut
  await sidebarAlert.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="floor-reference-thumbs"] [data-testid^="floor-reference-thumb-"]').length === 7)
  await toggleDelete.click()

  // 只读成员在空间设计侧栏看不到上传与铅笔，但仍可点击缩略图查看大图
  project.leader = { userId: 'OTHER-USER', username: 'leader', displayName: '负责人', role: 'LEADER', permissions: ['READ', 'EDIT'] }
  project.collaborators = [{ userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'COLLABORATOR', permissions: ['READ'] }]
  await page.reload({ waitUntil: 'networkidle' })
  await referencesSection.waitFor()
  await thumbItems().first().waitFor()
  assert.equal(await sidebarUploadButton.count(), 0, '只读成员不显示侧栏上传入口')
  assert.equal(await toggleDelete.count(), 0, '只读成员不显示侧栏删除入口')
  await referencesSection.getByTestId('floor-reference-thumb-1').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="floor-reference-preview-image"]')?.getAttribute('src')?.endsWith('/pop-3.png'))
  project.leader = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] }
  project.collaborators = []
  await page.reload({ waitUntil: 'networkidle' })
  await sidebarUploadButton.waitFor()
  await toggleDelete.waitFor()
  await thumbItems().first().waitFor()

  // 场景 6：画布侧栏上传未结束时，在工作台删除同楼层旧图；上传完成只合入新增项，不写回刚删除的旧图。
  let releaseRaceUpload
  uploadGate = new Promise(resolve => { releaseRaceUpload = resolve })
  const raceUploadStarted = page.waitForRequest(request => request.url().includes('/images/upload'))
  await sidebarUploadInput.setInputFiles({ name: '竞态上传.png', mimeType: 'image/png', buffer: png })
  await raceUploadStarted
  await page.evaluate(({ floorId }) => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push({
    path: '/workspace/project-bench', query: { view: 'overview', floorId },
  }), { floorId })
  await editor.waitFor()
  await names().getByText('参考图2', { exact: true }).waitFor()
  const putsBeforeRaceDelete = referencesPutCount
  let releaseRaceDeletePut
  putGate = new Promise(resolve => { releaseRaceDeletePut = resolve })
  const raceDeleteRequest = page.waitForRequest(isReferencesPut)
  await editor.getByTestId('remove-reference-image').first().click()
  await raceDeleteRequest
  const raceUploadFinished = page.waitForResponse(response => response.url().includes('/images/upload'))
  releaseRaceUpload()
  await raceUploadFinished
  await page.waitForTimeout(100)
  assert.equal(referencesPutCount, putsBeforeRaceDelete + 1, '上传合入应等待删除保存完成后再提交')
  const raceAddRequest = page.waitForRequest(isReferencesPut)
  releaseRaceDeletePut()
  const raceAddBody = (await raceAddRequest).postDataJSON()
  assert.ok(!raceAddBody.referenceImages.some(image => image.url.endsWith('/pop-2.png')), '上传完成不能把刚删除的旧图写回')
  assert.ok(raceAddBody.referenceImages.some(image => image.name === '竞态上传'), '上传完成只合入本次新增参考图')
  await names().getByText('竞态上传', { exact: true }).waitFor()
  assert.equal(await names().getByText('参考图2', { exact: true }).count(), 0, '已删除旧图不应重新出现')
  await page.reload({ waitUntil: 'networkidle' })
  await names().getByText('竞态上传', { exact: true }).waitFor()
  assert.equal(await names().getByText('参考图2', { exact: true }).count(), 0, '刷新后仍不出现已删除旧图')

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('楼层参考图 UI 通过：项目工作台上传/保存期间禁用编辑、连续新增及删除后刷新恢复、失败重试、只读权限；空间设计侧栏参考图三块均分、缩略图切换大图与滚轮滚动、补传、铅笔删除状态、保存失败与只读权限；跨入口上传与删除并发不覆盖。API 和图片来源均为模拟。')
} finally {
  await browser?.close()
  app.kill()
}
