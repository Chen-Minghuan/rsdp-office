import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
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
let browser
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)

  const projectId = 'OPRJ-REQ'
  const floorId = 'OFLR-REQ'
  let requirementsText = '1、会议室配置长桌与会议椅\n2、开放办公区需要 60 个工位\n3、会议室保留投影设备与白板\n4、预留客户接待区\n1.2 米以上净高'
  let requirementsRevision = 1
  let attachments = [{
    attachmentId: 'OPRA-1', fileName: '已有需求.pdf', fileType: 'pdf', fileSize: 12,
    parseStatus: 'READY', parseError: null, uploadedAt: '2026-12-15T10:00:00',
  }]
  let summaryPostRequests = 0
  let summaryPatchRequests = 0
  const project = {
    projectId, name: '需求录入项目', customerRequirements: requirementsText, requirementsRevision,
    status: 'DESIGNING', leader: { userId: 'BOSS-1', username: 'boss', displayName: '主号', role: 'LEADER', permissions: ['READ', 'EDIT'] },
    collaborators: [], floors: [{ projectId, floorId, name: '1F', sortOrder: 0, spaceMode: 'UNDECIDED', referenceImages: [] }],
  }
  const analyzeRequests = []
  const uploadedFiles = []
  const deletedIds = []
  const patchBodies = []
  let newSeq = 0

  const respond = (route, data) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })

  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'BOSS-1', username: 'boss', displayName: '主号', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    if (path === '/api/v1/office/projects' && method === 'GET') {
      project.customerRequirements = requirementsText
      project.requirementsRevision = requirementsRevision
      return respond(route, [project])
    }
    if (path === '/api/v1/office/projects/budgets') return respond(route, {})
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && method === 'GET') {
      return respond(route, { projectId, floors: [{ floorId, floorName: '1F', sortOrder: 0, spaceMode: 'UNDECIDED', zones: [], ungroupedSpaces: [] }] })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments` && method === 'GET') {
      return respond(route, { attachments, requirementsRevision, customerRequirements: requirementsText })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments` && method === 'POST') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
      const file = form.get('file')
      uploadedFiles.push(file.name)
      const attachment = {
        attachmentId: `OPRA-NEW-${++newSeq}`, fileName: file.name, fileType: file.name.split('.').at(-1).toLowerCase(),
        fileSize: file.size, parseStatus: 'READY', parseError: null, uploadedAt: '2026-12-15T11:00:00',
      }
      attachments = [...attachments, attachment]
      requirementsRevision++
      return respond(route, { attachment, requirementsRevision })
    }
    const deleteMatch = path.match(new RegExp(`^/api/v1/office/projects/${projectId}/requirements/attachments/([^/]+)$`))
    if (deleteMatch && method === 'DELETE') {
      const attachmentId = decodeURIComponent(deleteMatch[1])
      deletedIds.push(attachmentId)
      const target = attachments.find(item => item.attachmentId === attachmentId)
      attachments = attachments.filter(item => item.attachmentId !== attachmentId)
      requirementsRevision++
      return respond(route, { attachment: target, requirementsRevision })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/analyze` && method === 'POST') {
      const form = await new Response(request.postDataBuffer(), { headers: { 'Content-Type': request.headers()['content-type'] } }).formData()
      const files = form.getAll('files').map(file => file.name)
      const attachmentIds = form.getAll('attachmentIds')
      analyzeRequests.push({ files, attachmentIds })
      return respond(route, { conclusion: '1、会议室配置长桌与会议椅\n2、开放办公区需要 60 个工位' })
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements` && method === 'PATCH') {
      const body = request.postDataJSON()
      patchBodies.push(body)
      requirementsText = body.customerRequirements
      requirementsRevision++
      project.customerRequirements = requirementsText
      project.requirementsRevision = requirementsRevision
      return respond(route, project)
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/summary`) {
      if (method === 'POST') summaryPostRequests++
      if (method === 'PATCH') summaryPatchRequests++
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 400, message: '不应触发需求总结模型', data: null }) })
    }
    if (path.endsWith('/room-scheme')) return respond(route, { activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/canvas')) return respond(route, null)
    return respond(route, [])
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const benchUrl = `${baseUrl}/workspace/project-bench?floorId=${floorId}`
  await page.goto(benchUrl, { waitUntil: 'networkidle' })
  const section = page.getByTestId('project-requirements-section')
  const checklistItems = section.getByTestId('requirement-checklist-item')
  await checklistItems.first().waitFor()
  assert.equal(await checklistItems.count(), 5)
  assert.match(await checklistItems.nth(4).innerText(), /^5\. 1\.2 米以上净高$/, '行首小数未被当作列表编号')
  assert.equal(await section.getByRole('checkbox').count(), 0, '需求要点不再提供勾选按钮')
  assert.equal(await section.locator('.box').count(), 0)
  assert.equal(summaryPostRequests, 0, '进入页面不自动调用百炼生成要点')
  const waitRequirementPatch = () => page.waitForResponse(response =>
    new URL(response.url()).pathname === `/api/v1/office/projects/${projectId}/requirements`
    && response.request().method() === 'PATCH')

  // 行内编辑：点击文字进入编辑，回车保存、失焦保存、Esc 取消，所有要点均可改
  assert.equal(await checklistItems.nth(0).locator('.box').count(), 0)
  await checklistItems.nth(0).click()
  const firstEdit = section.getByLabel('编辑需求要点 1')
  await firstEdit.waitFor()
  assert.equal(await firstEdit.inputValue(), '会议室配置长桌与会议椅')
  await firstEdit.fill('会议室配置圆桌与会议椅')
  await mkdir('screenshots/requirements-entry', { recursive: true })
  await page.screenshot({ path: 'screenshots/requirements-entry/inline-edit.png' })
  const firstEditResponse = waitRequirementPatch()
  await firstEdit.press('Enter')
  await firstEditResponse
  await section.getByLabel('编辑需求要点 1').waitFor({ state: 'detached' })
  assert.match(await checklistItems.nth(0).innerText(), /^1\. 会议室配置圆桌与会议椅$/)
  assert.equal(patchBodies.at(-1).customerRequirements,
    '1、会议室配置圆桌与会议椅\n2、开放办公区需要 60 个工位\n3、会议室保留投影设备与白板\n4、预留客户接待区\n1.2 米以上净高')
  const editsAfterEnter = patchBodies.length

  await checklistItems.nth(1).click()
  const cancelEdit = section.getByLabel('编辑需求要点 2')
  await cancelEdit.fill('临时修改不应保存')
  await cancelEdit.press('Escape')
  await section.getByLabel('编辑需求要点 2').waitFor({ state: 'detached' })
  assert.match(await checklistItems.nth(1).innerText(), /^2\. 开放办公区需要 60 个工位$/, 'Esc 取消恢复原文')
  assert.equal(patchBodies.length, editsAfterEnter, 'Esc 不触发保存')

  await checklistItems.nth(2).click()
  const blurEdit = section.getByLabel('编辑需求要点 3')
  await blurEdit.fill('会议室保留投影与白板')
  const blurResponse = waitRequirementPatch()
  await section.locator('.bar-title').click()
  await blurResponse
  await section.getByLabel('编辑需求要点 3').waitFor({ state: 'detached' })
  assert.match(await checklistItems.nth(2).innerText(), /^3\. 会议室保留投影与白板$/, '失焦自动保存')
  assert.equal(patchBodies.at(-1).customerRequirements,
    '1、会议室配置圆桌与会议椅\n2、开放办公区需要 60 个工位\n3、会议室保留投影与白板\n4、预留客户接待区\n1.2 米以上净高')
  await page.reload({ waitUntil: 'networkidle' })
  await checklistItems.first().waitFor()
  assert.match(await checklistItems.nth(0).innerText(), /^1\. 会议室配置圆桌与会议椅$/, '刷新后保留修改后的要点')
  assert.match(await checklistItems.nth(2).innerText(), /^3\. 会议室保留投影与白板$/)
  assert.match(await checklistItems.nth(4).innerText(), /^5\. 1\.2 米以上净高$/, '编辑其它条目不得把行首小数 1.2 改成 2')
  assert.equal(summaryPostRequests, 0, '行内编辑与刷新均不调用百炼')

  // 搜索：全部保留、高亮、默认定位第一条、上下循环
  await section.getByRole('button', { name: '搜索项目需求', exact: true }).click()
  const searchInput = section.getByLabel('筛选需求要点')
  await searchInput.fill('会议室')
  assert.equal(await checklistItems.count(), 5, '搜索时保留全部需求条目')
  assert.equal(await section.locator('mark.req-highlight').count(), 2, '命中关键词高亮显示')
  await page.screenshot({ path: 'screenshots/requirements-entry/search-highlight.png' })
  assert.equal(await checklistItems.nth(0).evaluate(el => el.classList.contains('current-match')), true, '自动定位第一条命中项')
  assert.equal(await section.getByTestId('requirement-match-count').innerText(), '1/2')
  const nextMatch = section.getByRole('button', { name: '下一个匹配', exact: true })
  const prevMatch = section.getByRole('button', { name: '上一个匹配', exact: true })
  await nextMatch.click()
  assert.equal(await checklistItems.nth(2).evaluate(el => el.classList.contains('current-match')), true)
  assert.equal(await section.getByTestId('requirement-match-count').innerText(), '2/2')
  await nextMatch.click()
  assert.equal(await section.getByTestId('requirement-match-count').innerText(), '1/2', '下一条在末尾循环回第一条')
  assert.equal(await checklistItems.nth(0).evaluate(el => el.classList.contains('current-match')), true)
  await prevMatch.click()
  assert.equal(await section.getByTestId('requirement-match-count').innerText(), '2/2', '上一条在开头循环到最后一条')
  await searchInput.fill('不存在')
  assert.equal(await checklistItems.count(), 5, '无匹配时仍显示全部条目')
  assert.equal(await section.locator('mark.req-highlight').count(), 0)
  await section.getByTestId('requirement-search-empty').waitFor()
  assert.equal(await nextMatch.isDisabled(), true)
  await searchInput.fill('')
  assert.equal(await section.locator('.current-match').count(), 0)
  await section.getByRole('button', { name: '搜索项目需求', exact: true }).click()

  // 进入项目需求录入弹窗：原附件可见、文本可编辑
  await section.getByRole('button', { name: '上传需求附件', exact: true }).click()
  let dialog = page.getByTestId('requirements-entry-dialog')
  await dialog.waitFor()
  await dialog.getByRole('heading', { name: '项目需求录入', exact: true }).waitFor()
  await dialog.getByTestId('requirement-entry-existing-file').filter({ hasText: '已有需求.pdf' }).waitFor()
  const requirementsBeforeDialog = requirementsText
  assert.equal(await dialog.getByLabel('解析后的结论').inputValue(), requirementsBeforeDialog)

  // 首次打开：暂存新文件、AI 解析使用原附件+新文件，手动修改后取消不落库
  await dialog.getByLabel('选择需求文件').setInputFiles([
    { name: '新增A.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-A') },
    { name: '新增B.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK-B') },
  ])
  assert.equal(await dialog.getByTestId('requirement-entry-staged-file').count(), 2)
  await dialog.getByTestId('requirement-analyze-button').click()
  await dialog.getByText('AI 解析完成，可手动修改结论后保存', { exact: true }).waitFor()
  assert.deepEqual(analyzeRequests.at(-1), { files: ['新增A.pdf', '新增B.docx'], attachmentIds: ['OPRA-1'] })
  assert.equal(await dialog.getByLabel('解析后的结论').inputValue(), '1、会议室配置长桌与会议椅\n2、开放办公区需要 60 个工位')
  await dialog.getByLabel('解析后的结论').fill('1、人工修改后的结论')
  assert.equal(uploadedFiles.length, 0, 'AI 解析预览不保存新文件')
  assert.equal(requirementsText, requirementsBeforeDialog, 'AI 解析预览不改项目需求')
  await dialog.getByRole('button', { name: '关闭项目需求录入', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(attachments.length, 1, '取消弹窗不留下新文件')
  assert.equal(requirementsText, requirementsBeforeDialog, '取消弹窗不保存需求文本')
  assert.equal(deletedIds.length, 0)

  // 再次打开：删除原附件、添加新文件、AI 解析后保存，统一落库
  await section.getByRole('button', { name: '上传需求附件', exact: true }).click()
  dialog = page.getByTestId('requirements-entry-dialog')
  await dialog.waitFor()
  await dialog.getByRole('button', { name: '删除文件 已有需求.pdf', exact: true }).click()
  assert.equal(await dialog.getByTestId('requirement-entry-existing-file').count(), 0)
  assert.equal(deletedIds.length, 0, '删除原附件同样先暂存')
  await dialog.getByLabel('选择需求文件').setInputFiles({
    name: '最终需求.md', mimeType: 'text/markdown', buffer: Buffer.from('# 最终需求'),
  })
  assert.equal(await dialog.getByTestId('requirement-entry-staged-file').count(), 0, '不支持的文件格式不进入待上传列表')
  await dialog.getByRole('alert').filter({ hasText: '仅支持 PDF、DOC、DOCX 文件' }).waitFor()
  await dialog.getByLabel('选择需求文件').setInputFiles({
    name: '最终需求.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-FINAL'),
  })
  assert.equal(await dialog.getByTestId('requirement-entry-staged-file').count(), 1)
  await dialog.getByTestId('requirement-analyze-button').click()
  await dialog.getByText('AI 解析完成，可手动修改结论后保存', { exact: true }).waitFor()
  assert.deepEqual(analyzeRequests.at(-1), { files: ['最终需求.pdf'], attachmentIds: [] })
  await dialog.getByLabel('解析后的结论').fill('1、最终确认结论\n保留独立办公室')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(deletedIds, ['OPRA-1'])
  assert.deepEqual(uploadedFiles, ['最终需求.pdf'])
  assert.equal(patchBodies.length, 3)
  assert.equal(patchBodies.at(-1).customerRequirements, '1、最终确认结论\n保留独立办公室')
  assert.deepEqual(attachments.map(item => item.fileName), ['最终需求.pdf'])
  await checklistItems.first().waitFor()
  assert.match(await checklistItems.nth(0).innerText(), /^1\. 最终确认结论$/)
  assert.match(await checklistItems.nth(1).innerText(), /^2\. 保留独立办公室$/)
  assert.equal(summaryPostRequests, 0, '保存后不调用百炼重新生成要点')

  // 重新打开回读保存结果
  await section.getByRole('button', { name: '上传需求附件', exact: true }).click()
  dialog = page.getByTestId('requirements-entry-dialog')
  await dialog.getByTestId('requirement-entry-existing-file').filter({ hasText: '最终需求.pdf' }).waitFor()
  assert.equal(await dialog.getByLabel('解析后的结论').inputValue(), '1、最终确认结论\n保留独立办公室')
  assert.equal(summaryPostRequests, 0)
  assert.equal(summaryPatchRequests, 0)
  await mkdir('screenshots/requirements-entry', { recursive: true })
  await page.screenshot({ path: 'screenshots/requirements-entry/dialog.png' })
  await dialog.getByRole('button', { name: '关闭项目需求录入', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  assert.deepEqual(errors, [], `不应有未捕获错误：${errors.join('; ')}`)
  console.log('需求录入弹窗与搜索高亮回归通过：文件暂存/删除/取消不落库、AI解析预览、保存统一落库、搜索高亮与上下循环定位。API 全部模拟。')
} finally {
  await browser?.close()
  app.kill()
}
