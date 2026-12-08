import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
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
  cwd,
  env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})
const outDir = process.env.OUT_DIR || '/tmp/rsdp-quotation'
let browser
try {
  let ready = false
  for (let attempt = 0; attempt < 75; attempt++) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break } } catch {}
    if (app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready)
  await mkdir(outDir, { recursive: true })
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  const exportIds = []
  const draftExportBodies = []
  const confirmBodies = []
  const matchBodies = []
  const confirmExportRequests = []
  let exportFails = false
  let confirmFails = false
  let matchFails = false
  let matchResponse = null
  let downloads = 0
  // 楼层方案确认状态：null = 从未确认；current:false = 已失效；current:true = 有效
  let proposalConfirmation = null
  page.on('pageerror', error => errors.push(error.message))
  page.on('download', () => { downloads++ })
  const waitForMatch = dialog => dialog.locator('[data-testid="quotation-confirm-button"][data-checking="false"]').waitFor()

  const project = {
    projectId: 'PROJ-1', name: '报价测试项目', customerRequirements: '', requirementsRevision: 1,
    leader: { userId: 'DEALER-1', username: 'dealer', displayName: '经销商主号', role: 'LEADER' },
    collaborators: [], referenceImages: [],
    floors: [{ projectId: 'PROJ-1', floorId: 'FLOOR-1', name: '1F', sortOrder: 1 }],
  }
  let previewSources
  const preview = {
    projectId: 'PROJ-1', projectName: '报价测试项目', pricingMode: 'COEFFICIENT', pricingValue: 1.2,
    generatedAt: '2026-11-18T15:00:00',
    floors: [{
      floorId: 'FLOOR-1', floorName: '1F', factoryTotal: 344, dealTotal: 412.8,
      spaces: [{
        zoneId: 'Z1', zoneName: '开放办公区', factoryTotal: 344, dealTotal: 412.8,
        lines: [{
          productId: 'V-DESK', rspuId: 'RSPU-1', productName: '1.2米单人位职员台', imageUrl: null,
          variant: '默认规格 / PB', qty: 1, factoryPrice: 344, unitPrice: 412.8, subtotal: 412.8, issue: null,
        }],
      }],
    }],
    totals: { lineCount: 1, missingFactoryPriceLines: 0, factoryTotal: 344, dealTotal: 412.8 },
  }

  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: {
    userId: 'DEALER-1', username: 'dealer', displayName: '经销商主号', role: 'DEALER',
  } } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
    if (path === '/api/v1/office/projects' && request.method() === 'GET') return respond([project])
    if (path === '/api/v1/office/projects/PROJ-1/quotation/preview') {
      const result = structuredClone(preview)
      result.pricingValue = Number(new URL(request.url()).searchParams.get('value'))
      const line = result.floors[0].spaces[0].lines[0]
      if (line.rspuId === 'RSPU-1') {
        line.unitPrice = Math.round(344 * result.pricingValue * 100) / 100
        line.subtotal = line.unitPrice * line.qty
      }
      return respond({ ...result, proposalConfirmationIds: previewSources ?? (proposalConfirmation?.current ? { 'FLOOR-1': proposalConfirmation.confirmationId } : {}) })
    }
    if (path === '/api/v1/office/projects/PROJ-1/quotation/latest') return respond(null)
    if (path === '/api/v1/office/projects/PROJ-1/quotation/confirmed-match' && request.method() === 'POST') {
      matchBodies.push(request.postDataJSON())
      if (matchFails) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 500, message: '模拟核对失败' }) })
      return respond(matchResponse || { matched: false, quotationId: null, revision: null, createdAt: null })
    }
    if (path === '/api/v1/office/projects/PROJ-1/quotation/export' && request.method() === 'POST') {
      draftExportBodies.push(request.postDataJSON())
      return route.fulfill({
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        body: Buffer.from('mock draft xlsx content'),
      })
    }
    const exportById = path.match(/^\/api\/v1\/office\/projects\/PROJ-1\/quotation\/([^/]+)\/export$/)
    if (exportById && exportById[1] !== 'latest' && request.method() === 'GET') {
      exportIds.push(exportById[1])
      confirmExportRequests.push('export')
      if (exportFails) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 400, message: '模拟导出失败' }) })
      return route.fulfill({
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        body: Buffer.from('mock xlsx content'),
      })
    }
    if (path === '/api/v1/office/projects/PROJ-1/quotation/confirm' && request.method() === 'POST') {
      const body = request.postDataJSON()
      confirmBodies.push(body)
      confirmExportRequests.push('confirm')
      if (body.proposalConfirmationIds?.['FLOOR-1'] !== proposalConfirmation?.confirmationId) return route.fulfill({ json: { code: 400, message: '方案已变化，请重新试算' } })
      if (confirmFails) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 400, message: '模拟确认失败' }) })
      return respond({
        quotationId: 'QT-MOCK-1', projectId: 'PROJ-1', projectName: '报价测试项目', revision: 1, status: 'CONFIRMED',
        pricingMode: body.pricingMode, pricingValue: body.pricingValue, goodsTotal: 412.8,
        serviceFee: 100, logisticsFee: 50, fees: body.fees, totalAmount: 613.4,
        lineCount: 1, missingPriceLines: 0, createdBy: 'DEALER-1', createdAt: '2026-11-18T15:01:00', lines: [],
      })
    }
    if (path === '/api/v1/office/projects/PROJ-1') return respond(project)
    if (path.endsWith('/proposal-confirmation')) return respond(proposalConfirmation)
    if (path.endsWith('/canvas') || path.endsWith('/workspace/me')) return respond(null)
    return respond([])
  })

  await page.goto(`${baseUrl}/workspace/quotes`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '商品报价', exact: true }).waitFor()
  await page.getByText('1.2米单人位职员台', { exact: true }).waitFor()

  // 方案确认门禁：从未确认 → 已失效 → 有效，三种状态分别断言横幅与按钮
  const confirmButton = page.getByRole('button', { name: '确认报价', exact: true })
  const blockers = page.getByTestId('quote-confirmation-blockers')
  await blockers.waitFor()
  assert.match(await blockers.innerText(), /1F/)
  assert.match(await blockers.innerText(), /尚未确认方案/)
  assert.match(await blockers.innerText(), /去项目清单确认/)
  assert.equal(await confirmButton.isDisabled(), true, '楼层方案未确认时确认报价按钮禁用')

  proposalConfirmation = { confirmationId: 'PROP-1', canvasRevision: 1, confirmedAt: '2026-11-18T14:00:00', current: false }
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('1.2米单人位职员台', { exact: true }).waitFor()
  await blockers.waitFor()
  assert.match(await blockers.innerText(), /已失效，需重新确认/)
  assert.equal(await confirmButton.isDisabled(), true, '方案确认已失效时确认报价按钮禁用')

  proposalConfirmation = { confirmationId: 'PROP-1', canvasRevision: 2, confirmedAt: '2026-11-18T14:30:00', current: true }
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByText('1.2米单人位职员台', { exact: true }).waitFor()
  await confirmButton.waitFor()
  assert.equal(await blockers.count(), 0, '方案确认有效时不显示阻塞横幅')
  assert.equal(await confirmButton.isDisabled(), false, '方案确认有效后确认报价按钮启用')
  const coefficient = page.getByLabel('报价系数', { exact: true })
  assert.equal(await coefficient.inputValue(), '1')
  await coefficient.fill('1.2')
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await page.getByRole('button', { name: '重新试算', exact: true }).waitFor()

  await page.getByLabel('费用金额 1', { exact: true }).fill('100')
  await page.getByLabel('费用金额 2', { exact: true }).fill('50')
  await page.getByRole('button', { name: '＋ 添加其他费用', exact: true }).click()
  await page.getByRole('button', { name: '＋ 添加其他费用', exact: true }).click()
  await page.getByLabel('费用名称 3', { exact: true }).fill('额外服务费')
  await page.getByLabel('费用金额 3', { exact: true }).fill('20.10')
  await page.getByLabel('费用名称 4', { exact: true }).fill('加急费')
  await page.getByLabel('费用金额 4', { exact: true }).fill('30.50')
  await page.getByRole('button', { name: '＋ 添加其他费用', exact: true }).click()
  await page.getByLabel('费用名称 5', { exact: true }).fill('待删除费用')
  await page.getByLabel('费用金额 5', { exact: true }).fill('999')
  await page.getByRole('button', { name: '删除费用 5', exact: true }).click()
  assert.equal(await page.getByLabel('费用名称 5', { exact: true }).count(), 0)
  assert.match(await page.locator('.sticky.bottom-0').innerText(), /¥613\.40/)

  await page.getByRole('button', { name: '确认报价', exact: true }).click()
  const dialog = page.getByTestId('quotation-preview-dialog')
  await dialog.waitFor()
  await waitForMatch(dialog)
  assert.equal(confirmBodies.length, 0)
  assert.match(await dialog.innerText(), /额外服务费/)
  assert.match(await dialog.innerText(), /加急费/)
  assert.match(await dialog.innerText(), /¥613\.40/)
  const box = await dialog.boundingBox()
  assert.ok(Math.abs(box.x + box.width / 2 - 800) < 2, '弹窗应水平居中')
  assert.deepEqual(await dialog.locator('footer button').allTextContents(), ['确认', '确认并下载 Excel', '取消'])
  assert.equal(await dialog.getByRole('button', { name: '下载草稿' }).isVisible(), true)
  await page.screenshot({ path: `${outDir}/01-quotation-dialog.png`, animations: 'disabled' })

  await page.getByLabel('费用金额 1', { exact: true }).evaluate(input => {
    input.value = '999'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  assert.match(await dialog.innerText(), /¥613\.40/, '弹窗金额不随背景编辑变化')
  const expectedPayload = {
    proposalConfirmationIds: { 'FLOOR-1': 'PROP-1' },
    pricingMode: 'COEFFICIENT', pricingValue: 1.2,
    fees: [
      { name: '服务费', amount: 100 },
      { name: '物流搬运安装费', amount: 50 },
      { name: '额外服务费', amount: 20.1 },
      { name: '加急费', amount: 30.5 },
    ],
    lines: [{ floorId: 'FLOOR-1', zoneId: 'Z1', zoneName: '开放办公区', productId: 'V-DESK', qty: 1, unitPrice: 412.8 }],
  }
  const draftDownloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载草稿' }).click()
  assert.match((await draftDownloadPromise).suggestedFilename(), /报价测试项目-报价草稿\.xlsx$/)
  assert.deepEqual(draftExportBodies, [expectedPayload], '下载草稿使用冻结载荷')
  assert.equal(confirmBodies.length, 0, '下载草稿不确认报价')
  assert.equal(await dialog.isVisible(), true)
  const downloadPromise = page.waitForEvent('download')
  await dialog.getByTestId('quotation-confirm-download-button').click()
  const download = await downloadPromise
  assert.match(download.suggestedFilename(), /报价测试项目-报价单\.xlsx$/)
  await page.getByText(/已确认报价 QT-MOCK-1/).waitFor()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(confirmExportRequests, ['confirm', 'export'], '组合操作必须先确认再导出')
  assert.equal(confirmBodies.length, 1)
  assert.equal(exportIds.length, 1)
  assert.equal(downloads, 2)
  assert.deepEqual(matchBodies[0], expectedPayload, '核对与确认使用同一冻结载荷')
  assert.deepEqual(confirmBodies[0], expectedPayload)
  assert.equal(exportIds[0], 'QT-MOCK-1', '导出按确认返回的报价 ID 取已保存快照')

  await page.getByRole('button', { name: '确认报价', exact: true }).click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  const confirmCountBeforeExportFailure = confirmBodies.length
  const exportCountBeforeExportFailure = exportIds.length
  const downloadCountBeforeExportFailure = downloads
  exportFails = true
  await dialog.getByTestId('quotation-confirm-download-button').click()
  await dialog.getByRole('alert').filter({ hasText: '模拟导出失败' }).waitFor()
  await dialog.getByRole('button', { name: '下载 Excel', exact: true }).waitFor()
  assert.equal(confirmBodies.length, confirmCountBeforeExportFailure + 1)
  assert.equal(exportIds.length, exportCountBeforeExportFailure + 1)
  assert.equal(downloads, downloadCountBeforeExportFailure, 'JSON 错误不能作为 Excel 下载')
  assert.equal(await dialog.count(), 1, '确认成功但导出失败时保留弹窗')
  assert.deepEqual(confirmExportRequests.slice(-2), ['confirm', 'export'])
  assert.equal(await dialog.getByRole('button', { name: '已确认', exact: true }).isDisabled(), true, '导出失败后不能重复确认')

  exportFails = false
  const retryDownloadPromise = page.waitForEvent('download')
  await dialog.getByTestId('quotation-confirm-download-button').click()
  await retryDownloadPromise
  await dialog.waitFor({ state: 'detached' })
  assert.equal(confirmBodies.length, confirmCountBeforeExportFailure + 1, '重试下载不能重复确认')
  assert.equal(exportIds.length, exportCountBeforeExportFailure + 2)
  assert.equal(downloads, downloadCountBeforeExportFailure + 1)
  assert.deepEqual(confirmExportRequests.slice(-3), ['confirm', 'export', 'export'])
  assert.equal(exportIds.at(-1), exportIds.at(-2), '重试下载沿用同一报价 ID')
  assert.equal(exportIds.at(-1), 'QT-MOCK-1')
  assert.equal(await page.getByLabel('费用金额 1', { exact: true }).inputValue(), '999', '关闭弹窗保留页内编辑')

  await page.getByRole('button', { name: '确认报价', exact: true }).click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  const exportCountBeforeConfirmFailure = exportIds.length
  const downloadCountBeforeConfirmFailure = downloads
  confirmFails = true
  await dialog.getByTestId('quotation-confirm-download-button').click()
  await dialog.getByRole('alert').filter({ hasText: '模拟确认失败' }).waitFor()
  assert.equal(exportIds.length, exportCountBeforeConfirmFailure, '确认失败不能发起导出')
  assert.equal(downloads, downloadCountBeforeConfirmFailure)
  assert.equal(confirmExportRequests.at(-1), 'confirm')
  assert.equal(await dialog.count(), 1, '确认失败保留弹窗')
  confirmFails = false
  await dialog.getByRole('button', { name: '取消', exact: true }).click()

  // 冻结草稿后别处重新确认方案：提交保持旧 ID，服务端拒绝；重新试算才绑定新 ID。
  await confirmButton.click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  proposalConfirmation = { ...proposalConfirmation, confirmationId: 'PROP-2', canvasRevision: 9 }
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await dialog.getByRole('alert').filter({ hasText: '方案已变化，请重新试算' }).waitFor()
  assert.equal(confirmBodies.at(-1).proposalConfirmationIds['FLOOR-1'], 'PROP-1')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  previewSources = {}
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await blockers.waitFor()
  assert.match(await blockers.innerText(), /请重新试算/)
  assert.equal(await confirmButton.isDisabled(), true, '缺少试算快照 ID 时不能确认')
  previewSources = undefined
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await blockers.waitFor({ state: 'detached' })
  await confirmButton.click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  const exportCountBeforeSingleConfirm = exportIds.length
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(confirmBodies.at(-1).proposalConfirmationIds['FLOOR-1'], 'PROP-2')
  assert.equal(exportIds.length, exportCountBeforeSingleConfirm, '单独确认不能触发导出')
  assert.equal(confirmExportRequests.at(-1), 'confirm')

  // 核对接口失败时静默回退为未匹配，确认仍可用
  matchFails = true
  await confirmButton.click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  assert.equal(await dialog.getByRole('button', { name: '确认', exact: true }).isDisabled(), false)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  matchFails = false

  matchResponse = { matched: false, proposalError: '楼层「1F」的方案已变化，请重新试算后确认报价' }
  await confirmButton.click()
  await dialog.getByRole('alert').filter({ hasText: /方案已变化/ }).waitFor()
  assert.equal(await dialog.getByTestId('quotation-confirm-button').isDisabled(), true)
  assert.equal(await dialog.getByTestId('quotation-confirm-download-button').isDisabled(), true)
  assert.equal(await dialog.getByTestId('quotation-confirmed-meta').count(), 0)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  matchResponse = null

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '确认报价', exact: true }).click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  assert.equal(await dialog.getByTestId('quotation-confirm-download-button').isVisible(), true)
  assert.equal(await dialog.getByRole('button', { name: '确认', exact: true }).isVisible(), true)
  assert.equal(await dialog.getByRole('button', { name: '下载草稿' }).isVisible(), true)
  await page.screenshot({ path: `${outDir}/02-quotation-mobile.png`, animations: 'disabled' })
  await dialog.getByRole('button', { name: '取消', exact: true }).click()

  // 已确认版本识别：匹配时禁用确认并展示版本与时间
  matchResponse = { matched: true, quotationId: 'QT-OLD', revision: 3, createdAt: '2026-11-18T15:01:00.000+08:00' }
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.getByRole('button', { name: '确认报价', exact: true }).click()
  await dialog.waitFor()
  await waitForMatch(dialog)
  assert.deepEqual(await dialog.locator('footer button').allTextContents(), ['已确认', '下载 Excel', '取消'])
  const confirmedButton = dialog.getByRole('button', { name: '已确认', exact: true })
  assert.equal(await confirmedButton.isDisabled(), true, '已确认报价不能重复确认')
  assert.equal(await dialog.getByRole('button', { name: '下载草稿' }).count(), 0)
  const confirmedMeta = dialog.getByTestId('quotation-confirmed-meta')
  assert.match(await confirmedMeta.innerText(), /第 3 版/)
  assert.match(await confirmedMeta.innerText(), /2026-11-18 15:01:00/)
  assert.equal(await dialog.getByTestId('quotation-confirm-download-button').isDisabled(), false)
  assert.equal(await dialog.getByRole('button', { name: '取消', exact: true }).isDisabled(), false)
  assert.deepEqual(matchBodies.at(-1), confirmBodies.at(-1), '核对与确认使用同一冻结载荷')
  const confirmCountBeforeConfirmedDownload = confirmBodies.length
  const exportCountBeforeConfirmedDownload = exportIds.length
  const downloadCountBeforeConfirmedDownload = downloads
  await page.screenshot({ path: `${outDir}/03-quotation-confirmed.png`, animations: 'disabled' })
  const confirmedDownloadPromise = page.waitForEvent('download')
  await dialog.getByTestId('quotation-confirm-download-button').click()
  await confirmedDownloadPromise
  await dialog.waitFor({ state: 'detached' })
  assert.equal(confirmBodies.length, confirmCountBeforeConfirmedDownload, '已确认草稿只下载，不重复确认')
  assert.equal(exportIds.length, exportCountBeforeConfirmedDownload + 1)
  assert.equal(downloads, downloadCountBeforeConfirmedDownload + 1)
  assert.equal(confirmExportRequests.at(-1), 'export')
  assert.equal(exportIds.at(-1), 'QT-OLD', '已确认下载按核对返回的报价 ID 取快照')
  matchResponse = null

  await page.setViewportSize({ width: 1600, height: 1000 })
  const localLine = preview.floors[0].spaces[0].lines[0]
  Object.assign(localLine, {
    rspuId: 'OFFICE-LOCAL-P1', productName: '本地办公桌', factoryPrice: null, unitPrice: null, subtotal: null,
    issue: '本地商品缺参考价，请先在商品资料中补齐',
  })
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await page.getByText('本地商品参考价待补', { exact: true }).waitFor()
  assert.equal(await confirmButton.isDisabled(), true)

  Object.assign(localLine, { unitPrice: 1280, subtotal: 1280, issue: null })
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await page.getByText('本地商品参考价待补', { exact: true }).waitFor({ state: 'detached' })
  await confirmButton.click()
  await dialog.waitFor()
  assert.match(await dialog.getByRole('row').filter({ hasText: '本地办公桌' }).innerText(), /¥1,280\.00/)
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(confirmBodies.at(-1).lines[0].expectedLocalReferencePrice, 1280)
  assert.equal(confirmBodies.at(-1).lines[0].unitPrice, 1280)

  Object.assign(localLine, {
    rspuId: 'RSPU-2', productName: '公共目录办公桌', requiresPriceVerification: true, unitPrice: null, subtotal: null,
    issue: '该商品暂无公共销售价，请在 RSDP 补齐',
  })
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await page.getByText('公共商品销售价待补', { exact: true }).waitFor()
  assert.equal(await confirmButton.isDisabled(), true)

  Object.assign(localLine, { unitPrice: 1550, subtotal: 1550, issue: null })
  await page.getByRole('button', { name: '重新试算', exact: true }).click()
  await page.getByText('公共商品销售价待补', { exact: true }).waitFor({ state: 'detached' })
  await confirmButton.click()
  await dialog.waitFor()
  assert.match(await dialog.getByRole('row').filter({ hasText: '公共目录办公桌' }).innerText(), /¥1,550\.00/)
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(confirmBodies.at(-1).lines[0].expectedDisplayPrice, 1550)
  assert.equal(confirmBodies.at(-1).lines[0].unitPrice, 1550)

  assert.deepEqual(errors, [])
  console.log('报价 UI 通过：方案确认门禁、核对时方案换版、冻结草稿独立下载、按报价 ID 下载快照、确认和下载失败处理、窄屏、重复确认、本地参考价、公共销售价与缺价提示。全部 API 模拟。')
} catch (failure) {
  throw failure
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
