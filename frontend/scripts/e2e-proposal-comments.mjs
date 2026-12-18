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
  cwd,
  env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' },
  stdio: 'ignore',
})

const floorId = 'FLOOR-COMMENT'
const projectId = 'PROJECT-COMMENT'
const products = [
  { id: 'SKU-DESK', rspuId: 'RSPU-DESK', variantId: 'SKU-DESK', name: '单人位职员桌', variant: '1200x600x750 / 加配版', price: 979,
    widthMm: 1200, depthMm: 600, heightMm: 750, widthCm: 120, depthCm: 60, kind: 'desk', desc: '职员桌商品描述', uses: [] },
  { id: 'SKU-CHAIR', rspuId: 'RSPU-CHAIR', variantId: 'SKU-CHAIR', name: '其他空间办公椅', variant: '标准版', price: 300,
    widthMm: 600, depthMm: 600, heightMm: 900, widthCm: 60, depthCm: 60, kind: 'chair', desc: '', uses: [] },
]
const zones = [
  { id: 'BOSS', kind: 'zone', x: 0, y: 0, w: 6000, h: 4000, name: '总经办二', zoneType: 'EXECUTIVE_OFFICE', seats: 0, note: '原始空间需求，不应成为客户批注', tone: 'blue',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]] },
  { id: 'OPEN', kind: 'zone', x: 7000, y: 0, w: 6000, h: 4000, name: '开放办公区', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'green',
    reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, polygon: [[7000, 0], [13000, 0], [13000, 4000], [7000, 4000]] },
]
const furniture = [
  { id: 'F-DESK', kind: 'furniture', zoneId: 'BOSS', x: 900, y: 700, w: 1200, h: 600, rotation: 0,
    furnitureTemplateId: 'desk-straight', layoutConfirmed: true, label: '单人位职员桌', productId: 'SKU-DESK' },
  { id: 'F-CHAIR', kind: 'furniture', zoneId: 'OPEN', x: 7900, y: 700, w: 600, h: 600, rotation: 0,
    furnitureTemplateId: 'chair', layoutConfirmed: true, label: '其他空间办公椅', productId: 'SKU-CHAIR' },
]
const cart = [
  { lineId: 'L-DESK', projectId: floorId, zoneId: 'BOSS', zoneName: '总经办二', productId: 'SKU-DESK', qty: 1 },
  { lineId: 'L-CHAIR', projectId: floorId, zoneId: 'OPEN', zoneName: '开放办公区', productId: 'SKU-CHAIR', qty: 1 },
]
const canvas = { projectId: floorId, revision: 1, mode: 'design', designZoneId: null, objects: [...zones, ...furniture], files: [], blank: false, schemeToken: 'TOKEN-COMMENT' }
const savedCanvases = []
let canvasWrites = 0
let commentWrites = 0
let failCommentSave = false
let pauseCommentSave
let browser

function delayNextCommentSave() {
  let started, release
  const ready = new Promise(resolve => { started = resolve })
  const gate = new Promise(resolve => { release = resolve })
  pauseCommentSave = { started, gate }
  return { ready, release }
}

try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1500, height: 850 } })
  await context.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
  })
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'DEALER' },
  } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return ok([{
      projectId, name: '批注项目', customerRequirements: '', requirementsRevision: 1,
      leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] },
      collaborators: [], referenceImages: [], floors: [{ projectId, floorId, name: '1F', sortOrder: 1 }],
    }])
    if (path === '/api/v1/office/projects/budgets') return ok({ [projectId]: { budgetTotal: 0, budgetStatus: 'PENDING_PRICING' } })
    if (path === `/api/v1/office/projects/${projectId}/space-structure`) return ok({
      projectId, revision: 1,
      floors: [{
        floorId, floorName: '1F', sortOrder: 1,
        zones: [{
          zoneId: 'ZONE-OFFICE', name: '办公区', color: '#FACC15', sortOrder: 0,
          spaces: [
            { spaceId: 'SPACE-BOSS', name: '总经办二', sortOrder: 0, canvasZoneId: 'BOSS' },
            { spaceId: 'SPACE-OPEN', name: '开放办公区', sortOrder: 1, canvasZoneId: 'OPEN' },
          ],
        }],
        ungroupedSpaces: [],
      }],
    })
    if (path === '/api/v1/office/products') return ok(products)
    if (path === `/api/v1/office/projects/${floorId}/canvas`) {
      if (method === 'PUT') {
        canvasWrites++
        Object.assign(canvas, request.postDataJSON())
      }
      return ok(canvas)
    }
    const commentPath = `/api/v1/office/floors/${floorId}/spaces/`
    if (method === 'PUT' && path.startsWith(commentPath) && path.endsWith('/customer-comment')) {
      commentWrites++
      const zoneId = path.slice(commentPath.length).split('/')[0]
      const payload = request.postDataJSON()
      const pause = pauseCommentSave
      if (pause) {
        pauseCommentSave = undefined
        pause.started()
        await pause.gate
      }
      if (failCommentSave) return route.fulfill({ status: 500, json: { code: 500, message: '模拟批注保存失败' } })
      assert.deepEqual(Object.keys(payload).sort(), ['baseCanvasRevision', 'customerComment', 'schemeToken'])
      assert.equal(payload.baseCanvasRevision, canvas.revision)
      assert.equal(payload.schemeToken, canvas.schemeToken)
      const zone = canvas.objects.find(object => object.kind === 'zone' && object.id === zoneId)
      assert.ok(zone)
      if (payload.customerComment) zone.customerComment = payload.customerComment
      else delete zone.customerComment
      canvas.revision++
      savedCanvases.push(structuredClone(canvas))
      return ok(canvas)
    }
    if (path === `/api/v1/office/projects/${floorId}/cart`) return ok(cart)
    if (path.endsWith('/room-scheme')) return ok({ activeSlot: 'A', alternativeSaved: false, confirmedSlot: null })
    if (path.endsWith('/proposal-confirmation')) return ok(null)
    if (path.endsWith('/render-previews')) return ok([])
    if (path.includes('/quotation/latest')) return ok(null)
    return ok([])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${baseUrl}/proposal?floorId=${floorId}`, { waitUntil: 'networkidle' })
  await page.getByTestId('proposal-space-detail').getByText('总经办二', { exact: true }).first().waitFor()
  await page.locator('.comment-panel').click()

  const editor = page.getByTestId('proposal-comment-editor')
  await editor.waitFor()
  assert.match(await editor.getAttribute('data-placeholder') || '', /输入 @ 可引用当前空间的商品/)
  assert.doesNotMatch(await editor.innerText(), /原始空间需求/, '需求描述不得自动复制到客户批注')
  await page.getByRole('dialog', { name: '客户批注' }).getByText('保存批注', { exact: true }).waitFor()

  await editor.click()
  const candidates = page.getByTestId('proposal-comment-product-list')
  await editor.dispatchEvent('compositionstart')
  await page.keyboard.insertText('@')
  await editor.dispatchEvent('compositionend')
  await candidates.waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('＠')
  await candidates.waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Backspace')
  const dialog = page.getByRole('dialog', { name: '客户批注' })
  const dialogBeforeList = await dialog.boundingBox()
  await page.keyboard.type('@')
  await candidates.waitFor()
  const editorBox = await editor.boundingBox()
  const listBox = await candidates.boundingBox()
  const dialogAfterList = await dialog.boundingBox()
  assert.ok(listBox && listBox.width >= 320 && listBox.width <= 390, '商品二级列表应保持约 360px 紧凑宽度')
  assert.ok(editorBox && listBox && listBox.width < editorBox.width, '商品列表不得铺满批注编辑区')
  assert.ok(dialogBeforeList && dialogAfterList && Math.abs(dialogBeforeList.height - dialogAfterList.height) <= 1,
    '打开商品列表不得撑高客户批注弹窗')
  assert.equal(await candidates.evaluate(element => getComputedStyle(element).maxHeight), '224px')
  assert.equal(await candidates.getByTestId('proposal-comment-product-header').count(), 1)
  assert.match(await candidates.getByTestId('proposal-comment-product-header').innerText(), /引用当前空间商品[\s\S]*1 件/)
  assert.equal(await candidates.getByTestId('proposal-comment-product-footer').count(), 0, '商品列表不显示底部说明栏')
  assert.equal(await candidates.getByTestId('proposal-comment-product-option').count(), 1, '只能引用当前空间商品')
  assert.equal(await candidates.getByTestId('proposal-comment-product-thumb').count(), 1, '每个商品应显示缩略图')
  const firstOption = candidates.getByTestId('proposal-comment-product-option').first()
  assert.match(await firstOption.innerText(), /单人位职员桌[\s\S]*1200x600x750 \/ 加配版[\s\S]*× 1/)
  assert.equal(await firstOption.getAttribute('aria-selected'), null, '商品列表不设置键盘选中态')
  assert.doesNotMatch(await candidates.innerText(), /其他空间办公椅/)
  if (process.env.PROPOSAL_COMMENT_MENTION_SCREENSHOT) {
    await page.screenshot({ path: process.env.PROPOSAL_COMMENT_MENTION_SCREENSHOT, fullPage: true })
  }

  let mentions = editor.getByTestId('proposal-comment-mention')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expectCount(page, mentions, 0)
  assert.equal(await candidates.isVisible(), true, '上下键、Enter、Esc 不得操作或关闭商品列表')
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Backspace')
  await page.keyboard.type('@')
  await candidates.waitFor()
  await candidates.getByTestId('proposal-comment-product-option').click()

  await expectCount(page, mentions, 1)
  assert.equal((await mentions.first().innerText()).trim(), '@单人位职员桌')
  assert.match(await editor.innerText(), /1\.@单人位职员桌/)
  await page.keyboard.type(' 换成白色。')
  await page.keyboard.type('@')
  await candidates.getByTestId('proposal-comment-product-option').click()
  await expectCount(page, mentions, 2)
  await page.keyboard.type(' 再核对尺寸。')
  assert.match(await editor.innerText(), /1\.@单人位职员桌 换成白色。2\.@单人位职员桌 再核对尺寸。/)

  const mentionStyle = await mentions.first().evaluate(element => ({
    color: getComputedStyle(element).color,
    decoration: getComputedStyle(element).textDecorationLine,
  }))
  assert.match(mentionStyle.decoration, /underline/)
  assert.equal(mentionStyle.color, 'rgb(124, 58, 237)', '商品引用使用现有紫色强调色')
  const number = editor.getByTestId('proposal-comment-number').first()
  assert.equal(await number.evaluate(element => getComputedStyle(element).textDecorationLine), 'none')
  assert.notEqual(await number.evaluate(element => getComputedStyle(element).color), mentionStyle.color)
  await number.click()
  assert.equal(await page.getByTestId('proposal-reference-product-detail').count(), 0, '编号不可点击')

  await mentions.first().click()
  const productDetail = page.getByTestId('proposal-reference-product-detail')
  await productDetail.waitFor()
  assert.match(await productDetail.innerText(), /1200x600x750 \/ 加配版/)
  assert.match(await productDetail.innerText(), /1200 × 600 mm/)
  assert.match(await productDetail.innerText(), /¥979/)
  await productDetail.getByTestId('proposal-reference-product-close').click()
  await productDetail.waitFor({ state: 'detached' })
  assert.match(await editor.innerText(), /换成白色。2\.@单人位职员桌/, '关闭商品详情必须保留批注草稿')

  const savesBeforeExplicitSave = savedCanvases.length
  const canvasWritesBeforeExplicitSave = canvasWrites
  await page.getByTestId('proposal-comment-save').click()
  await page.getByTestId('proposal-comment-save').waitFor({ state: 'detached' })
  assert.ok(savedCanvases.length > 0, '保存批注必须实际提交空间批注')
  const savedZone = savedCanvases.at(-1).objects.find(object => object.id === 'BOSS')
  assert.equal(savedZone.note, '原始空间需求，不应成为客户批注')
  assert.deepEqual(savedZone.customerComment, {
    version: 1,
    blocks: [
      { type: 'product', mentionId: savedZone.customerComment.blocks[0].mentionId, productId: 'SKU-DESK', productName: '单人位职员桌' },
      { type: 'text', text: ' 换成白色。' },
      { type: 'product', mentionId: savedZone.customerComment.blocks[2].mentionId, productId: 'SKU-DESK', productName: '单人位职员桌' },
      { type: 'text', text: ' 再核对尺寸。' },
    ],
  })
  assert.ok(savedZone.customerComment.blocks[0].mentionId)
  assert.ok(savedZone.customerComment.blocks[2].mentionId)
  assert.notEqual(savedZone.customerComment.blocks[0].mentionId, savedZone.customerComment.blocks[2].mentionId)
  assert.match(await page.locator('.comment-panel').innerText(), /1\.@单人位职员桌 换成白色。2\.@单人位职员桌/)
  await page.waitForTimeout(950)
  assert.equal(savedCanvases.length - savesBeforeExplicitSave, 1, '一次明确保存不得在防抖窗口后再重复写入')
  assert.equal(canvasWrites, canvasWritesBeforeExplicitSave, '没有待同步修改时保存批注不会提交整张画布')

  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.comment-panel').click()
  mentions = page.getByTestId('proposal-comment-editor').getByTestId('proposal-comment-mention')
  await expectCount(page, mentions, 2)
  if (process.env.PROPOSAL_COMMENT_SCREENSHOT) {
    await page.screenshot({ path: process.env.PROPOSAL_COMMENT_SCREENSHOT, fullPage: true })
  }

  await editor.evaluate(element => {
    const first = element.querySelector('[data-mention-id]')
    const range = document.createRange()
    range.setStartBefore(first)
    range.collapse(true)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Delete')
  await expectCount(page, mentions, 1)
  assert.equal((await editor.getByTestId('proposal-comment-number').innerText()).trim(), '1.', '删除前一个引用后剩余引用自动顺排')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.comment-panel').click()
  await expectCount(page, mentions, 2)
  await mentions.nth(1).click()
  await page.getByTestId('proposal-reference-product-detail').waitFor()
  await page.getByTestId('proposal-reference-product-close').click()

  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(false)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.type(' 保存失败也不能丢。')
  failCommentSave = true
  await page.getByTestId('proposal-comment-save').click()
  await page.locator('.comment-save-error').waitFor()
  assert.match(await page.locator('.comment-save-error').innerText(), /500|失败/)
  assert.match(await editor.innerText(), /保存失败也不能丢。/, '接口失败时必须保留批注草稿')
  assert.doesNotMatch(await page.locator('.comment-panel').innerText(), /保存失败也不能丢。/, '接口失败时清单卡片不得提前更新')
  failCommentSave = false
  await page.getByTestId('proposal-comment-save').click()
  await page.getByTestId('proposal-comment-save').waitFor({ state: 'detached' })

  cart.splice(0, 1)
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.comment-panel').click()
  await expectCount(page, mentions, 2)
  await mentions.first().click()
  await page.locator('.proposal-toast').getByText('该商品已不在当前空间清单', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('proposal-reference-product-detail').count(), 0)
  await editor.click()
  await page.keyboard.type('@')
  await page.getByTestId('proposal-comment-product-list').getByText('当前空间暂无可引用商品', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.type('第一行')
  await page.keyboard.press('Enter')
  await page.keyboard.type('第二行')
  await page.getByTestId('proposal-comment-save').click()
  await page.getByTestId('proposal-comment-save').waitFor({ state: 'detached' })
  const multilineComment = savedCanvases.at(-1).objects.find(object => object.id === 'BOSS').customerComment
  assert.deepEqual(multilineComment.blocks, [{ type: 'text', text: '第一行\n第二行' }], '保存数据中的一个 Enter 只能产生一个换行符')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.comment-panel').click()
  assert.equal(await editor.innerText(), '第一行\n第二行', '一次 Enter 在保存刷新后只能保留一个换行')
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(false)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.press('Enter')
  await page.getByTestId('proposal-comment-save').click()
  await page.getByTestId('proposal-comment-save').waitFor({ state: 'detached' })
  const trailingNewlineComment = savedCanvases.at(-1).objects.find(object => object.id === 'BOSS').customerComment
  assert.deepEqual(trailingNewlineComment.blocks, [{ type: 'text', text: '第一行\n第二行\n' }], '末尾一次 Enter 也只能产生一个换行符')

  await page.locator('.comment-panel').click()
  await editor.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    range.collapse(false)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await page.keyboard.type(' A空间保存中。')
  const save = page.getByTestId('proposal-comment-save')
  const commentDialog = page.getByRole('dialog', { name: '客户批注' })
  const closeComment = commentDialog.getByRole('button', { name: '关闭详情' })
  const firstSave = delayNextCommentSave()
  await save.click()
  await firstSave.ready
  assert.equal(await editor.getAttribute('contenteditable'), 'false', '保存请求未返回时原编辑器必须锁定')
  await closeComment.click()
  const nav = page.getByTestId('proposal-group-nav')
  const officeGroup = nav.getByTestId('proposal-group').filter({ hasText: '办公区' })
  const openOfficeSpace = async () => {
    await officeGroup.waitFor()
    if (await officeGroup.getByTestId('proposal-space-item').count() === 0) await officeGroup.getByTestId('proposal-group-item').click()
    await officeGroup.getByTestId('proposal-space-item').filter({ hasText: '开放办公区' }).click()
    await page.getByTestId('proposal-space-detail').getByText('开放办公区', { exact: true }).first().waitFor()
  }
  await openOfficeSpace()
  await page.locator('.comment-panel').click()
  await editor.click()
  await page.keyboard.type('B空间未保存草稿')
  assert.equal(await save.isDisabled(), true, '旧空间写入期间允许在另一空间起草并暂停提交')
  firstSave.release()
  await commentDialog.getByRole('button', { name: '保存批注', exact: true }).waitFor()
  assert.equal(await editor.isVisible(), true, '空间A的旧保存响应不得关闭空间B的批注')
  assert.match(await editor.innerText(), /B空间未保存草稿/, '空间A的旧保存响应不得清除空间B的草稿')
  await save.click()
  await save.waitFor({ state: 'detached' })
  assert.match(await page.locator('.comment-panel').innerText(), /B空间未保存草稿/)

  await page.locator('.comment-panel').click()
  await editor.fill('重新打开前已提交的批注')
  const previousSave = delayNextCommentSave()
  await save.click()
  await previousSave.ready
  const writesWithOnePending = commentWrites
  await closeComment.click()
  await page.locator('.comment-panel').click()
  await editor.fill('最新批注应在刷新后保留')
  assert.equal(await save.isDisabled(), true, '关闭重开不能同时提交同一修订的旧批注与新批注')
  assert.equal(commentWrites, writesWithOnePending)
  previousSave.release()
  await commentDialog.getByRole('button', { name: '保存批注', exact: true }).waitFor()
  assert.equal(await editor.innerText(), '最新批注应在刷新后保留')
  await save.click()
  await save.waitFor({ state: 'detached' })
  assert.equal(commentWrites, writesWithOnePending + 1)
  await page.reload({ waitUntil: 'networkidle' })
  await openOfficeSpace()
  const retainedComment = page.getByTestId('proposal-space-detail').locator('.comment-panel')
  await retainedComment.getByText('最新批注应在刷新后保留', { exact: true }).waitFor()

  const draftKey = `rsdp-office-v01:MOCK-USER:${floorId}`
  const localChairX = 8100
  await page.evaluate(({ key, x }) => {
    const draft = JSON.parse(localStorage.getItem(key))
    draft.canvasRevision += 4
    draft.objects.find(object => object.id === 'F-CHAIR').x = x
    localStorage.setItem(key, JSON.stringify(draft))
  }, { key: draftKey, x: localChairX })
  const remoteChair = canvas.objects.find(object => object.id === 'F-CHAIR')
  remoteChair.x = 8300
  canvas.revision++
  await page.reload({ waitUntil: 'networkidle' })
  await openOfficeSpace()
  await retainedComment.click()
  await editor.fill('另存批注不影响两侧的排版')
  const canvasWritesBeforeDraft = canvasWrites
  await save.click()
  await save.waitFor({ state: 'detached' })
  assert.equal(canvasWrites, canvasWritesBeforeDraft, '恢复本地画布草稿后保存批注也不能提交全量画布')
  assert.equal(canvas.objects.find(object => object.id === 'F-CHAIR').x, 8300, '保留其他成员已保存的几何修改')
  const persistedChairX = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).objects.find(object => object.id === 'F-CHAIR').x, draftKey)
  assert.equal(persistedChairX, localChairX, '保存批注后保留未同步的本地排版')

  canvas.objects.find(object => object.id === 'OPEN').customerComment = {
    version: 1, blocks: [{ type: 'text', text: '其他成员新保存的批注' }],
  }
  canvas.revision++
  await retainedComment.click()
  await editor.fill('保留有冲突的批注草稿')
  const writesBeforeConflict = commentWrites
  await save.click()
  await commentDialog.getByText('客户批注已变化，请刷新后重试', { exact: true }).waitFor()
  assert.equal(await editor.innerText(), '保留有冲突的批注草稿')
  assert.equal(commentWrites, writesBeforeConflict, '已知批注冲突时不得覆盖其他成员的修改')
  assert.equal(canvasWrites, canvasWritesBeforeDraft)
  assert.deepEqual(errors, [], '页面不得出现运行时错误')
  console.log('Proposal customer comments passed: mentions, reload, failure recovery, ordered saves, draft geometry and comment conflicts')
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}

async function expectCount(page, locator, expected) {
  await page.waitForFunction(count => document.querySelectorAll('[data-testid="proposal-comment-mention"]').length === count, expected)
  assert.equal(await locator.count(), expected)
}
