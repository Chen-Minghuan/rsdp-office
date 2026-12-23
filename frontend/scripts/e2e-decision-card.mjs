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

const project = {
  projectId: 'PROJECT-DC',
  name: '深圳 HOS 办公项目',
  status: 'DESIGNING',
  customerRequirements: '交期30~45天，形象区高配，其余性价比。',
  requirementsRevision: 1,
  leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT'] },
  collaborators: [],
  floors: [{ projectId: 'PROJECT-DC', floorId: 'FLOOR-DC', name: '1F', sortOrder: 1, referenceImages: [{ url: '/uploads/images/ref.png', name: '参考图1' }] }],
}

let extractCalls = 0
let failExtract = false
let delayExtractMs = 0
let delaySaveMs = 0
let currentAnswers = {}
let emptyRequirements = false
let readOnly = false
let serverRevision = 1
const savePayloads = []

async function mockApi(context) {
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200,
    data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: readOnly ? 'USER' : 'DEALER' },
  } }))
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    const ok = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') {
      return ok([readOnly ? { ...project, leader: { ...project.leader, permissions: ['READ'] } } : project])
    }
    if (path === '/api/v1/office/projects/budgets') return ok({})
    if (path.endsWith('/reference-image')) return route.fulfill({ status: 404, json: { code: 404, message: 'not found' } })
    if (path === '/api/v1/office/projects/PROJECT-DC/requirements/decision-card/extract') {
      extractCalls++
      const delay = delayExtractMs
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
      if (failExtract) return route.fulfill({ status: 500, json: { code: 500, message: '项目需求识别失败：模型服务暂不可用，请稍后重试' } })
      return ok({
        sourceRevision: 1,
        cacheHit: false,
        requirementsEmpty: emptyRequirements,
        answers: currentAnswers,
        stats: { floorCount: 2, spaceCount: 7, areaSqm: 1200 },
      })
    }
    if (path === '/api/v1/office/projects/PROJECT-DC/requirements/decision-card/answers') {
      const body = route.request().postDataJSON()
      savePayloads.push(body)
      if (delaySaveMs > 0) await new Promise(resolve => setTimeout(resolve, delaySaveMs))
      if (body.requirementsRevision !== serverRevision) {
        return route.fulfill({ json: { code: 409, message: '项目需求已更新，请关闭问答卡并刷新后重新打开' } })
      }
      return ok({ answers: body?.answers || {}, customerRequirements: '1. 项目交付周期为30~45天', requirementsRevision: 2 })
    }
    if (path === '/api/v1/office/projects/PROJECT-DC/requirements/attachments') {
      return ok({ attachments: [], requirementsRevision: 1, customerRequirements: project.customerRequirements })
    }
    if (path.startsWith('/api/v1/office/projects/') && path.endsWith('/canvas')) return ok(null)
    if (path.startsWith('/api/v1/office/projects/') && path.endsWith('/cart')) return ok([])
    if (path === '/api/v1/office/products') return ok([])
    if (path === '/api/v1/office/product-bundles') return ok([])
    if (path === '/api/v1/products/capabilities') return ok({ managed: true })
    if (path === '/api/v1/products/page') return ok({ rows: [], total: 0, catalogTotal: 0, activeTotal: 0, page: 1, size: 20 })
    if (path === '/api/v1/products/browse') return ok({ rows: [], total: 0, catalogTotal: 0, localTotal: 0, canManageLocal: false })
    if (path === '/api/v1/products/browse/facets') return ok({ categories: [], colors: [], tags: [], suppliers: [], priceBands: [] })
    if (path === '/api/v1/office/favorites/product-ids') return ok([])
    if (path === '/api/v1/office/projects/PROJECT-DC/favorites/product-ids') return ok([])
    return ok([])
  })
}

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('测试预览服务启动失败，请先执行 pnpm build')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  await mockApi(context)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const openOverview = async (waitUntil = 'networkidle') => {
    await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=FLOOR-DC', { waitUntil })
    await page.getByTestId('overview-open-canvas-edit').waitFor()
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-testid="overview-open-canvas-edit"]')
      return button && !button.disabled
    })
  }
  const progressText = async () => (await page.getByTestId('decision-progress').innerText()).replace(/\s+/g, ' ').trim()

  // 0. 工作台总览顶部「空间编辑」不直接跳转：先提示，确认后只高亮右下角按钮，用户再点它才进入问答卡。
  await openOverview()
  const mainNav = page.getByRole('navigation', { name: '主导航' })
  const spaceNav = mainNav.getByRole('link', { name: '空间编辑', exact: true })
  const editButton = page.getByTestId('overview-open-canvas-edit')
  await spaceNav.click()
  await page.getByTestId('space-edit-guard-dialog').waitFor()
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '工作台点顶部空间编辑先提示不跳转')
  assert.equal(await page.getByTestId('decision-card-dialog').count(), 0, '提示框不直接弹出问答卡')
  assert.equal(await editButton.isDisabled(), true, '提示框打开时右下角按钮禁用')
  assert.equal(await page.getByTestId('overview-open-canvas-guide').count(), 0, '确认前不显示按钮高亮气泡')
  await page.getByTestId('space-edit-guard-cancel').click()
  await page.getByTestId('space-edit-guard-dialog').waitFor({ state: 'detached' })
  assert.equal(await editButton.isDisabled(), false, '取消提示后右下角按钮恢复可用')
  await spaceNav.click()
  await page.getByTestId('space-edit-guard-dialog').waitFor()
  await page.getByTestId('space-edit-guard-confirm').click()
  await page.getByTestId('space-edit-guard-dialog').waitFor({ state: 'detached' })
  const guide = page.getByTestId('overview-open-canvas-guide')
  await guide.waitFor()
  assert.equal((await guide.innerText()).trim(), '请点这里')
  assert.equal(await page.getByTestId('decision-card-dialog').count(), 0, '确认提示后不直接弹出问答卡')
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '确认提示后仍留在项目工作台')
  assert.equal(await editButton.isDisabled(), false, '确认提示后右下角按钮恢复可用')
  assert.equal(await editButton.evaluate(el => getComputedStyle(el).outlineStyle), 'solid', '确认后右下角按钮显示高亮外圈')
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'overview-open-canvas-edit')
  assert.equal(await editButton.evaluate(el => document.activeElement === el), true, '确认后焦点移到右下角按钮')
  await editButton.click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.equal(await guide.count(), 0, '点击高亮按钮后引导气泡消失')
  await page.getByTestId('decision-close').click()
  await page.getByTestId('decision-card-dialog').waitFor({ state: 'detached' })

  // 1. AI 识别出 2 题：6 题全部出现，无答案的 4 题在前，有答案的 2 题在后并预选，用户可改。
  currentAnswers = {
    delivery: { value: { tier: '30_45' }, source: 'ai' },
    quality: { value: { mode: 'SPLIT', highZones: ['reception', 'executive', 'boardroom'], upgradeToS: false }, source: 'ai' },
  }
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.ok(extractCalls >= 1, '项目需求可用后后台预抽取')
  assert.equal(await progressText(), '第 1 / 6 题', '共 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'budget', '无答案题优先')
  assert.deepEqual(
    await page.locator('.decision-brief-label').allInnerTexts(),
    ['预算区间', '布局与尺度', '风格基调', '合规与限制', '交期策略', '品质配比'],
    '左侧画像顺序跟随题目顺序',
  )
  const projectInfo = await page.getByTestId('decision-project-info').innerText()
  assert.match(projectInfo, /深圳 HOS 办公项目/)
  assert.match(projectInfo, /1,200㎡/)
  assert.match(projectInfo, /2 层 · 7 个空间/)
  assert.match(projectInfo, /已传参考图/)
  assert.equal(await page.getByTestId('decision-option-budget-500_900').evaluate(el => el.classList.contains('selected')), false)
  await page.getByTestId('decision-option-budget-500_900').click()
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'layout')
  await page.getByTestId('decision-option-layout-COMPACT_120').click()
  await page.getByTestId('decision-followup-layout-COMPACT_120').waitFor()
  await page.getByTestId('decision-target-seats-input').fill('120')
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'style')
  await page.getByTestId('decision-option-style-MODERN_MINIMAL').click()
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'redlines')
  await page.getByTestId('decision-option-redlines-noLacquer').click()
  await page.getByTestId('decision-option-redlines-bidding').click()
  await page.getByTestId('decision-bid-tag-FLAME_RETARDANT').click()
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery', '有答案的题排在后面')
  assert.equal(await progressText(), '第 5 / 6 题')
  assert.equal(await page.getByTestId('decision-option-delivery-30_45').evaluate(el => el.classList.contains('selected')), true, 'AI 答案预选')
  await page.getByTestId('decision-option-delivery-GT_45').click()
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'quality')
  assert.equal(await page.getByTestId('decision-option-quality-SPLIT').evaluate(el => el.classList.contains('selected')), true)
  await page.getByTestId('decision-followup-quality-SPLIT').waitFor()
  assert.match(await page.getByTestId('decision-next').innerText(), /完成并进入空间编辑/)
  await page.getByTestId('decision-next').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  assert.equal(savePayloads.length, 1)
  assert.equal(savePayloads[0].requirementsRevision, 1)
  const saved = savePayloads[0].answers
  assert.equal(saved.delivery.value.tier, 'GT_45')
  assert.equal(saved.delivery.source, 'confirmed', '用户修改预选答案后按确认保存')
  assert.equal(saved.quality.value.mode, 'SPLIT')
  assert.equal(saved.quality.source, 'ai', '未修改的预选答案保留 AI 来源')
  assert.equal(saved.budget.value.tier, '500_900')
  assert.equal(saved.budget.source, 'confirmed')
  assert.deepEqual(saved.layout.value, { pattern: 'COMPACT_120', targetSeats: '120', compactPref: 'EXACT_SEATS' })
  assert.equal(saved.layout.source, 'confirmed')
  assert.equal(saved.style.value.tone, 'MODERN_MINIMAL')
  assert.equal(saved.style.source, 'confirmed')
  assert.equal(saved.redlines.value.noLacquer, true)
  assert.equal(saved.redlines.value.bidding, true)
  assert.deepEqual(saved.redlines.value.biddingTags, ['TEN_RING_E0', 'FLAME_RETARDANT'])
  assert.equal(saved.redlines.source, 'confirmed')

  // 2. 没有 AI 答案时同样显示全部 6 题且全部空白，按原顺序排列；保存并跳过按默认策略保存。
  currentAnswers = {}
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.equal(await progressText(), '第 1 / 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery')
  assert.equal(await page.getByTestId('decision-option-delivery-30_45').evaluate(el => el.classList.contains('selected')), false)
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  assert.deepEqual(savePayloads[1].answers, {}, '空白题不自动补默认答案，只保存点过的题')

  // 3. 6 题都有 AI 答案：仍打开答题卡并全部预选，不再直接跳转。
  currentAnswers = {
    delivery: { value: { tier: 'GT_45' }, source: 'ai' },
    quality: { value: { mode: 'ALL_B' }, source: 'ai' },
    budget: { value: { tier: '900_1500' }, source: 'ai' },
    layout: { value: { pattern: 'COMFORT_140' }, source: 'ai' },
    style: { value: { tone: 'MODERN_MINIMAL' }, source: 'ai' },
    redlines: { value: { bidding: false, biddingTags: ['TEN_RING_E0'], noLacquer: false, elevatorLimit: false, elevatorDepth: 'KNOCKDOWN_FIRST', catalogLimit: false, catalogScope: 'PRIVATE_PLUS_PUBLIC', noneExplicit: true }, source: 'ai' },
  }
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '全部有答案也不直接跳转')
  assert.equal(await progressText(), '第 1 / 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery')
  assert.equal(await page.getByTestId('decision-option-delivery-GT_45').evaluate(el => el.classList.contains('selected')), true)
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  const allAnswered = savePayloads[2].answers
  assert.equal(allAnswered.delivery.value.tier, 'GT_45')
  assert.equal(allAnswered.style.value.tone, 'MODERN_MINIMAL')
  assert.equal(allAnswered.redlines.value.noneExplicit, true)
  for (const item of Object.values(allAnswered)) assert.equal(item.source, 'ai')

  // 4. AI 失败：不弹失败框，直接打开 6 题空白答题卡。
  failExtract = true
  currentAnswers = { delivery: { value: { tier: 'GT_45' }, source: 'ai' } }
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.equal(await page.locator('[data-testid="decision-failure-backdrop"]').count(), 0)
  assert.equal(await progressText(), '第 1 / 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery')
  assert.equal(await page.getByTestId('decision-option-delivery-30_45').evaluate(el => el.classList.contains('selected')), false)
  const beforeClose = savePayloads.length
  await page.getByTestId('decision-close').click()
  await page.getByTestId('decision-card-dialog').waitFor({ state: 'detached' })
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '点击 × 应留在项目工作台')
  assert.equal(savePayloads.length, beforeClose, '点击 × 不保存也不跳转')
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  assert.deepEqual(savePayloads[3].answers, {}, '空白跳过不保存答案')

  // 5. AI 超过 10 秒还没完成：不再等待，直接打开 6 题空白答题卡。
  failExtract = false
  currentAnswers = { delivery: { value: { tier: 'GT_45' }, source: 'ai' } }
  delayExtractMs = 12000
  await openOverview('domcontentloaded')
  const startedAt = Date.now()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor({ timeout: 15000 })
  const elapsed = Date.now() - startedAt
  assert.ok(elapsed >= 9000, `应等待约 10 秒再降级，实际 ${elapsed}ms`)
  assert.equal(await progressText(), '第 1 / 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery')
  assert.equal(await page.getByTestId('decision-option-delivery-30_45').evaluate(el => el.classList.contains('selected')), false)
  await page.waitForTimeout(2500)
  delayExtractMs = 0
  const beforeTimeoutClose = savePayloads.length
  await page.getByTestId('decision-close').click()
  await page.getByTestId('decision-card-dialog').waitFor({ state: 'detached' })
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench', '超时降级后点 × 仍留在项目工作台')
  assert.equal(savePayloads.length, beforeTimeoutClose, '点 × 不保存也不跳转')

  // 6. 项目需求完全为空：6 题打开时就高亮默认策略选项，用户可直接改或跳过；未改的按 default 保存。
  delayExtractMs = 0
  failExtract = false
  emptyRequirements = true
  currentAnswers = {}
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.equal(await progressText(), '第 1 / 6 题')
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'delivery')
  assert.equal(await page.getByTestId('decision-option-delivery-UNKNOWN').evaluate(el => el.classList.contains('selected')), false, '空需求时不高亮默认选项')
  await page.getByTestId('decision-option-delivery-30_45').click()
  const beforeEmptySave = savePayloads.length
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  const emptySaved = savePayloads[beforeEmptySave].answers
  assert.deepEqual(Object.keys(emptySaved), ['delivery'], '空需求时只保存用户点过的题')
  assert.deepEqual(emptySaved.delivery.value, { tier: '30_45' })
  assert.equal(emptySaved.delivery.source, 'confirmed')

  // The quick selections and the detailed compliance question edit the same answer.
  project.floors[0].referenceImages = []
  currentAnswers = { delivery: { value: { tier: '30_45' }, source: 'confirmed' } }
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-brief-style').click()
  await page.getByTestId('decision-quick-noLacquer').click()
  await page.getByTestId('decision-brief-redlines').click()
  assert.ok(await page.getByTestId('decision-option-redlines-noLacquer').evaluate(el => el.classList.contains('selected')))
  await page.getByTestId('decision-option-redlines-catalogLimit').click()
  await page.getByTestId('decision-scope-PRIVATE_ONLY').click()
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  const combinedAnswers = savePayloads.at(-1).answers
  assert.equal(combinedAnswers.redlines.value.noLacquer, true)
  assert.equal(combinedAnswers.redlines.value.catalogScope, 'PRIVATE_ONLY')
  assert.equal(combinedAnswers.delivery, undefined, '未改动的确认答案无需重新提交')

  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-brief-delivery').click()
  await page.getByTestId('decision-option-delivery-GT_45').click()
  serverRevision = 2
  await page.getByTestId('decision-skip').click()
  await page.getByTestId('decision-save-error').waitFor()
  assert.match(await page.getByTestId('decision-save-error').innerText(), /项目需求已更新/)
  assert.equal(savePayloads.at(-1).requirementsRevision, 1, '从打开时的修订提交')
  assert.equal(new URL(page.url()).pathname, '/workspace/project-bench')
  assert.ok(await page.getByTestId('decision-option-delivery-GT_45').evaluate(el => el.classList.contains('selected')))

  // 7. 自定义预算空值、非法工位数阻止继续；保存中锁定选项；最后一项不可取消；冲突取舍不残留。
  readOnly = false
  serverRevision = 1
  failExtract = false
  emptyRequirements = false
  currentAnswers = {}
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  await page.getByTestId('decision-brief-budget').click()
  await page.getByTestId('decision-option-budget-CUSTOM').click()
  await page.getByTestId('decision-next').click()
  await page.getByTestId('decision-validation-error').waitFor()
  assert.match(await page.getByTestId('decision-validation-error').innerText(), /预算/)
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'budget')
  await page.getByTestId('decision-custom-budget-input').fill('80')
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'layout')
  await page.getByTestId('decision-option-layout-COMPACT_120').click()
  await page.getByTestId('decision-target-seats-input').fill('12.5')
  await page.getByTestId('decision-next').click()
  await page.getByTestId('decision-validation-error').waitFor()
  assert.match(await page.getByTestId('decision-validation-error').innerText(), /工位/)
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'layout')
  await page.getByTestId('decision-target-seats-input').fill('120')
  await page.getByTestId('decision-next').click()
  assert.equal(await page.getByTestId('decision-card-dialog').getAttribute('data-step'), 'style')

  await page.getByTestId('decision-brief-quality').click()
  await page.getByTestId('decision-option-quality-SPLIT').click()
  await page.getByTestId('decision-high-room-reception').click()
  await page.getByTestId('decision-high-room-executive').click()
  await page.getByTestId('decision-high-room-boardroom').click()
  assert.equal(await page.getByTestId('decision-high-room-boardroom').evaluate(el => el.classList.contains('selected')), true, '不能取消最后一个高配空间')
  await page.getByTestId('decision-brief-redlines').click()
  await page.getByTestId('decision-option-redlines-bidding').click()
  await page.getByTestId('decision-bid-tag-TEN_RING_E0').click()
  assert.equal(await page.getByTestId('decision-bid-tag-TEN_RING_E0').evaluate(el => el.classList.contains('selected')), true, '不能取消最后一个招投标子项')
  await page.getByTestId('decision-brief-delivery').click()
  await page.getByTestId('decision-option-delivery-LE_10').click()
  await page.getByTestId('decision-split-CUSTOM_10').click()
  await page.getByTestId('decision-urgent-room-open_office').click()
  assert.equal(await page.getByTestId('decision-urgent-room-open_office').evaluate(el => el.classList.contains('selected')), true, '不能取消最后一个急用空间')

  await page.getByTestId('decision-brief-quality').click()
  await page.getByTestId('decision-option-quality-ALL_HIGH').click()
  await page.getByTestId('decision-brief-budget').click()
  await page.getByTestId('decision-option-budget-LE_500').click()
  await page.getByTestId('decision-followup-budget-conflict').waitFor()
  await page.getByTestId('decision-brief-quality').click()
  await page.getByTestId('decision-option-quality-SPLIT').click()
  assert.equal(await page.getByTestId('decision-followup-budget-conflict').count(), 0)
  const beforeConflictSave = savePayloads.length
  await page.getByTestId('decision-skip').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  const conflictSaved = savePayloads[beforeConflictSave].answers
  assert.equal(conflictSaved.budget.value.tier, 'LE_500')
  assert.equal('conflictResolution' in conflictSaved.budget.value, false, '冲突消失后不保存旧取舍')

  // 8. 保存请求在途时锁定题目区域，不能继续改选。
  delaySaveMs = 800
  currentAnswers = {}
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  await page.getByTestId('decision-option-delivery-30_45').click()
  const saveRequest = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/decision-card/answers'))
  await page.getByTestId('decision-skip').click()
  await saveRequest
  assert.notEqual(await page.locator('.decision-body').getAttribute('inert'), null, '保存中题目区域应不可交互')
  await page.getByTestId('decision-option-delivery-GT_45').dispatchEvent('click')
  assert.equal(await page.getByTestId('decision-option-delivery-30_45').evaluate(el => el.classList.contains('selected')), true)
  assert.equal(await page.getByTestId('decision-option-delivery-GT_45').evaluate(el => el.classList.contains('selected')), false)
  await page.waitForURL(url => url.pathname === '/canvas')
  delaySaveMs = 0

  // 9. AI 预抽取失败后，再次点击按钮应重新请求并预选。
  failExtract = true
  currentAnswers = { delivery: { value: { tier: 'GT_45' }, source: 'ai' } }
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  await page.getByTestId('decision-close').click()
  await page.getByTestId('decision-card-dialog').waitFor({ state: 'detached' })
  failExtract = false
  const beforeRetry = extractCalls
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.getByTestId('decision-card-dialog').waitFor()
  assert.ok(extractCalls > beforeRetry, '预抽取失败后再次点击应重新请求')
  await page.getByTestId('decision-brief-delivery').click()
  assert.equal(await page.getByTestId('decision-option-delivery-GT_45').evaluate(el => el.classList.contains('selected')), true, '重试成功后按 AI 答案预选')
  await page.getByTestId('decision-close').click()
  await page.getByTestId('decision-card-dialog').waitFor({ state: 'detached' })

  // Read-only members can enter the canvas without generating or saving a decision card.
  readOnly = true
  const beforeReadOnly = { extractCalls, saves: savePayloads.length }
  await openOverview()
  await mainNav.getByRole('link', { name: '空间编辑', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/canvas')
  assert.equal(await page.getByTestId('space-edit-guard-dialog').count(), 0, '只读成员无需完成空间问答，顶部入口直接进入画布')
  await openOverview()
  await page.getByTestId('overview-open-canvas-edit').click()
  await page.waitForURL(url => url.pathname === '/canvas')
  assert.equal(await page.getByTestId('decision-card-dialog').count(), 0)
  assert.deepEqual({ extractCalls, saves: savePayloads.length }, beforeReadOnly)

  assert.deepEqual(errors, [])
  console.log('Decision card e2e passed: six questions, prefills, timeouts, shared compliance selections, stale saves and read-only navigation.')
} finally {
  await browser?.close()
  app.kill()
}
