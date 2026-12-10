import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// 项目图片 UI 回归：独立端口 + 模拟 API。
// 覆盖：
// 1. 编辑项目点击「替换项目图片」上传期间禁用「保存修改」（显示「图片上传中…」），上传完成后允许保存并写入新图；
// 2. 存量多图项目进入编辑展示引导提示与「保留此图」，删掉一张仍剩多张时点击保存由前端拦截且不发请求，点击「保留此图」后可正常保存 1 张；
// 3. 新建项目上传图片期间禁用「创建项目」，上传完成后按钮变为「替换项目图片」且允许提交。
// 4. 改名保存期间锁定图片和重复提交；改名失败保留图片草稿，可解除锁定后重试并重新打开核对。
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

  const projectId = 'OPRJ-IMG'
  const floorId = 'OFLR-IMG'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64')
  const authUser = { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' }
  const project = {
    projectId, name: '项目图片测试项目', customerRequirements: '', requirementsRevision: 1, status: 'DESIGNING',
    leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [],
    referenceImages: [{ url: '/uploads/images/old-1.png', name: '旧项目图' }],
    floors: [{ floorId, projectId, name: '1F', sortOrder: 0, referenceImages: [] }],
  }

  let uploadSeq = 0
  let uploadGate = null
  let putReferencesCount = 0
  let renameGate = null
  let renameCount = 0
  let failRename = false
  const createdPayloads = []

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: authUser } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: '成功', data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([project])
    if (path === '/api/v1/office/projects' && request.method() === 'POST') {
      const body = request.postDataJSON()
      createdPayloads.push(body)
      return respond({
        ...project,
        projectId: 'OPRJ-NEW',
        name: body.name,
        referenceImages: body.referenceImages || [],
        floors: [{ floorId: 'OFLR-NEW', projectId: 'OPRJ-NEW', name: '1F', sortOrder: 0, referenceImages: [] }],
      })
    }
    if (path === `/api/v1/office/projects/${projectId}` && request.method() === 'PATCH') {
      renameCount++
      const body = request.postDataJSON()
      if (renameGate) await renameGate
      if (failRename) return respond(null, 500)
      project.name = body.name
      return respond(project)
    }
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/users/assignable') return respond([{ userId: 'MOCK-USER', username: 'test', displayName: '测试用户' }])
    if (path === '/api/v1/images/upload' && request.method() === 'POST') {
      if (uploadGate) await uploadGate
      uploadSeq++
      return respond([`/uploads/images/uploaded-${uploadSeq}.png`])
    }
    if (path === `/api/v1/office/projects/${projectId}/references` && request.method() === 'PATCH') {
      putReferencesCount++
      const body = request.postDataJSON()
      project.referenceImages = body.referenceImages || []
      return respond(project)
    }
    if (path.endsWith('/canvas')) return respond(null)
    return respond([])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const benchUrl = `${baseUrl}/workspace/project-bench?view=overview&floorId=${floorId}`
  const tree = page.locator('section[aria-label="项目与楼层"]')
  const settingsEntry = tree.locator('button[title="编辑项目名称和楼层名称"], button[title="管理项目成员"]')
  const editDialog = page.locator('form', { hasText: '编辑项目与楼层' })

  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  await settingsEntry.click()
  await editDialog.waitFor()

  // 场景 1：编辑弹窗点击「替换项目图片」，上传期间禁用保存并显示「图片上传中…」，上传完成后正常保存。
  const editEditor = editDialog.locator('[data-testid="reference-images-editor"]')
  await editEditor.getByRole('heading', { name: '项目图片', exact: true }).waitFor()
  assert.equal(await editEditor.locator('input[type="file"]').getAttribute('multiple'), null, '项目图片文件选择框不得允许多选')
  assert.equal((await editEditor.getByTestId('upload-reference-image').innerText()).trim(), '替换项目图片')

  let releaseEditUpload
  uploadGate = new Promise(resolve => { releaseEditUpload = resolve })
  const editUploadStarted = page.waitForRequest(request => request.url().includes('/images/upload'))
  await editEditor.locator('input[type="file"]').setInputFiles({ name: '新项目图.png', mimeType: 'image/png', buffer: png })
  await editUploadStarted

  const saveBtn = editDialog.locator('button[type="submit"]')
  await editEditor.getByRole('button', { name: '上传中…' }).waitFor()
  await saveBtn.filter({ hasText: '图片上传中…' }).waitFor({ timeout: 3000 })
  assert.equal(await saveBtn.isDisabled(), true, '上传期间必须禁用「保存修改」')
  // 即使通过脚本尝试提交表单也不得关闭弹窗或发送保存请求。
  await editDialog.evaluate(form => form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })))
  assert.equal(await editDialog.isVisible(), true, '上传期间提交不得关闭编辑弹窗')
  assert.equal(putReferencesCount, 0)

  const editUploadFinished = page.waitForResponse(response => response.url().includes('/images/upload'))
  releaseEditUpload()
  uploadGate = null
  await editUploadFinished
  await editEditor.getByText('新项目图', { exact: true }).waitFor()
  assert.equal(await saveBtn.isDisabled(), false, '上传完成后「保存修改」恢复可用')
  assert.equal((await saveBtn.innerText()).trim(), '保存修改')

  const putReq = page.waitForRequest(request => request.method() === 'PATCH' && request.url().includes(`/projects/${projectId}/references`))
  await saveBtn.click()
  const putBody = (await putReq).postDataJSON()
  assert.deepEqual(putBody.referenceImages, [{ url: '/uploads/images/uploaded-1.png', name: '新项目图' }])
  await editDialog.waitFor({ state: 'hidden' })

  // 改名请求未返回时，图片编辑必须锁定，重复提交也不能再发请求。
  await settingsEntry.click()
  await editDialog.getByLabel('编辑项目名称').fill('改名中项目')
  let releaseRename
  renameGate = new Promise(resolve => { releaseRename = resolve })
  const renameStarted = page.waitForRequest(request => request.method() === 'PATCH' && new URL(request.url()).pathname === `/api/v1/office/projects/${projectId}`)
  await saveBtn.click()
  await renameStarted
  await saveBtn.filter({ hasText: '保存中…' }).waitFor()
  assert.equal(await editEditor.getByTestId('upload-reference-image').count(), 0, '改名保存期间不得替换图片')
  assert.equal(await editEditor.getByTestId('remove-reference-image').count(), 0, '改名保存期间不得删除图片')
  await editDialog.evaluate(form => form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })))
  releaseRename()
  renameGate = null
  await editDialog.waitFor({ state: 'hidden' })
  assert.equal(renameCount, 1, '保存期间重复提交不得再次改名')
  assert.equal(putReferencesCount, 1, '未更换图片时不应发送图片保存请求')

  // 先换图再改名：改名失败保留图片草稿，解除锁定后可以重试保存同一张图。
  await settingsEntry.click()
  await editEditor.locator('input[type="file"]').setInputFiles({ name: '重试封面.png', mimeType: 'image/png', buffer: png })
  await editEditor.getByText('重试封面', { exact: true }).waitFor()
  await editDialog.getByLabel('编辑项目名称').fill('重试项目')
  failRename = true
  await saveBtn.click()
  await editDialog.locator('p[role="alert"]').waitFor()
  await editEditor.getByTestId('upload-reference-image').waitFor()
  assert.equal(await saveBtn.isDisabled(), false)
  failRename = false
  await saveBtn.click()
  await editDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(project.referenceImages, [{ url: '/uploads/images/uploaded-2.png', name: '重试封面' }])
  await settingsEntry.click()
  await editEditor.getByText('重试封面', { exact: true }).waitFor()
  await editDialog.getByRole('button', { name: '关闭', exact: true }).click()

  // 场景 2：存量 3 张项目图进入编辑弹窗，提示保留 1 张；删掉 1 张后仍剩 2 张时前端拦截不发请求；点击「保留此图」后正常保存。
  project.referenceImages = [
    { url: '/uploads/images/legacy-1.png', name: '历史图一' },
    { url: '/uploads/images/legacy-2.png', name: '历史图二' },
    { url: '/uploads/images/legacy-3.png', name: '历史图三' },
  ]
  await page.reload({ waitUntil: 'networkidle' })
  await settingsEntry.click()
  await editDialog.waitFor()

  await editEditor.getByTestId('reference-image-overflow-hint').waitFor()
  assert.equal(await editEditor.getByTestId('keep-only-reference-image').count(), 3)

  const putCountBeforeOverflow = putReferencesCount
  await editEditor.getByTestId('remove-reference-image').first().click()
  assert.equal(await editEditor.getByTestId('reference-image').count(), 2)
  await saveBtn.click()
  const overflowAlert = editDialog.locator('p[role="alert"]', { hasText: '项目图片最多保留 1 张' })
  await overflowAlert.waitFor()
  assert.equal(putReferencesCount, putCountBeforeOverflow, '存量多图未减到 1 张前不得发送保存请求')

  await editEditor.getByTestId('keep-only-reference-image').nth(1).click()
  assert.equal(await editEditor.getByTestId('reference-image').count(), 1)
  assert.equal(await editEditor.getByTestId('reference-image-overflow-hint').count(), 0)
  await editEditor.getByText('历史图三', { exact: true }).waitFor()

  const keepPutReq = page.waitForRequest(request => request.method() === 'PATCH' && request.url().includes(`/projects/${projectId}/references`))
  await saveBtn.click()
  assert.deepEqual((await keepPutReq).postDataJSON().referenceImages, [{ url: '/uploads/images/legacy-3.png', name: '历史图三' }])
  await editDialog.waitFor({ state: 'hidden' })

  // 场景 3：新建项目弹窗上传期间禁用「创建项目」，上传完成后允许创建并变为「替换项目图片」。
  authUser.role = 'DEALER'
  await page.reload({ waitUntil: 'networkidle' })
  await tree.getByRole('button', { name: /新建项目/ }).click()
  const createDialog = page.locator('form', { hasText: '创建办公项目' })
  await createDialog.waitFor()
  const createEditor = createDialog.locator('[data-testid="reference-images-editor"]')
  assert.equal((await createEditor.getByTestId('upload-reference-image').innerText()).trim(), '上传项目图片')
  await createDialog.locator('input[placeholder*="深圳"]').fill('新建单图项目')

  let releaseCreateUpload
  uploadGate = new Promise(resolve => { releaseCreateUpload = resolve })
  const createUploadStarted = page.waitForRequest(request => request.url().includes('/images/upload'))
  await createEditor.locator('input[type="file"]').setInputFiles({ name: '新建封面.png', mimeType: 'image/png', buffer: png })
  await createUploadStarted

  const createBtn = createDialog.locator('button[type="submit"]')
  await createEditor.getByRole('button', { name: '上传中…' }).waitFor()
  await createBtn.filter({ hasText: '图片上传中…' }).waitFor({ timeout: 3000 })
  assert.equal(await createBtn.isDisabled(), true, '新建项目图片上传期间必须禁用「创建项目」')

  const createUploadFinished = page.waitForResponse(response => response.url().includes('/images/upload'))
  releaseCreateUpload()
  uploadGate = null
  await createUploadFinished
  assert.equal((await createEditor.getByTestId('upload-reference-image').innerText()).trim(), '替换项目图片')
  assert.equal(await createBtn.isDisabled(), false)
  await createBtn.click()
  await createDialog.waitFor({ state: 'hidden' })
  assert.equal(createdPayloads.length, 1)
  assert.deepEqual(createdPayloads[0].referenceImages, [{ url: '/uploads/images/uploaded-3.png', name: '新建封面' }])

  assert.deepEqual(errors, [], '页面运行期间不得有未捕获脚本错误')
  console.log('项目图片 UI 回归通过：上传期间禁用保存/创建、保存期间锁定图片/重复提交、失败草稿重试与重开恢复、存量多图提示与保留、单图替换和新建。API 为模拟。')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
