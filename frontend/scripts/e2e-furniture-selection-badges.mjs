import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { chromium } from 'playwright'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const jiti = createJiti(import.meta.url, { alias: { '~': join(cwd, 'app') } })
const { MANUAL_FURNITURE_TEMPLATES } = await jiti.import(join(cwd, 'app/utils/manualFurniture.ts'))
const templates = MANUAL_FURNITURE_TEMPLATES.map(template => ({ id: template.id, widthMm: template.widthMm, depthMm: template.depthMm }))
assert.ok(templates.length > 0)
assert.equal(new Set(templates.map(template => template.id)).size, templates.length, '家具模板 ID 必须唯一')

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

let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先 pnpm build；预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1800, height: 1200 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'FURNITURE-BADGE-AUDIT', username: 'audit', displayName: '家具角标审计', role: 'USER' } } }))
  let savedCanvas = null
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    let data = []
    if (path === '/api/v1/office/projects') {
      data = [{ projectId: 'FURNITURE-BADGE-PROJECT', name: '家具角标审计', customerRequirements: '', requirementsRevision: 1,
        leader: { userId: 'FURNITURE-BADGE-AUDIT', username: 'audit', displayName: '家具角标审计', role: 'LEADER', permissions: ['READ', 'EDIT'] },
        collaborators: [], referenceImages: [], floors: [{ projectId: 'FURNITURE-BADGE-PROJECT', floorId: 'FURNITURE-BADGE-FLOOR', name: '默认楼层', sortOrder: 1 }] }]
    } else if (path.endsWith('/canvas')) {
      if (route.request().method() === 'PUT') savedCanvas = route.request().postDataJSON()
      data = savedCanvas
    } else if (path.endsWith('/FURNITURE-BADGE-PROJECT')) {
      data = null
    }
    return route.fulfill({ json: { code: 200, data } })
  })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(`${baseUrl}/canvas?floorId=FURNITURE-BADGE-FLOOR`, { waitUntil: 'networkidle' })
  const fallbackId = 'fallback-custom'
  savedCanvas = await page.evaluate(({ templates, fallbackId }) => {
    const key = 'rsdp-office-v01:FURNITURE-BADGE-AUDIT:FURNITURE-BADGE-PROJECT'
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    const columns = 7
    const cellSize = 4200
    const rows = Math.ceil((templates.length + 1) / columns)
    const zoneW = columns * cellSize
    const zoneH = rows * cellSize
    const furniture = templates.map((template, index) => ({
      id: template.id, kind: 'furniture', zoneId: 'Z', furnitureTemplateId: template.id, label: template.id,
      x: (index % columns) * cellSize + 100, y: Math.floor(index / columns) * cellSize + 100,
      w: template.widthMm, h: template.depthMm, rotation: 0, productId: '', layoutConfirmed: true,
      ...(index === 0 ? { layoutReference: { analysisId: 'REFERENCE-AUDIT', revision: 1, evidence: 'ESTIMATED' } } : {}),
    }))
    furniture.push({ id: fallbackId, kind: 'furniture', zoneId: 'Z', label: '无模板家具',
      x: (templates.length % columns) * cellSize + 100, y: Math.floor(templates.length / columns) * cellSize + 100,
      w: 1200, h: 700, rotation: 0, productId: '', layoutConfirmed: true })
    state.objects = [
      { id: 'Z', kind: 'zone', x: 0, y: 0, w: zoneW, h: zoneH, name: '全模板空间', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue', reviewUnit: 'mm', reviewConfirmation: { status: 'CONFIRMED' }, evidenceKind: 'MANUAL', geometrySource: 'manual_geometry', polygon: [[0, 0], [zoneW, 0], [zoneW, zoneH], [0, zoneH]] },
      ...furniture,
    ]
    state.canvasRevision = 1
    state.canvasMode = 'design'
    state.designZoneId = 'Z'
    state.cart = []
    state.floorPlan = null
    state.spaceTemplate = null
    localStorage.setItem(key, JSON.stringify(state))
    return { projectId: 'FURNITURE-BADGE-PROJECT', objects: state.objects, files: [], revision: 1, schemeToken: null, mode: 'design', designZoneId: 'Z', blank: false }
  }, { templates, fallbackId })
  await page.goto(`${baseUrl}/canvas?view=products&mode=design&zoneId=Z&floorId=FURNITURE-BADGE-FLOOR`, { waitUntil: 'networkidle' })
  const canvas = page.getByTestId('office-design-canvas')
  const glyphs = canvas.locator('.manual-furniture-glyph')
  const badges = page.locator('[data-testid^="furniture-selection-badge-"], [data-testid^="furniture-group-badge-"]')
  await glyphs.first().waitFor()

  const legend = page.getByTestId('selected-product-legend')
  await legend.waitFor()
  assert.equal((await legend.textContent()).trim(), '✓ 已选品', '② 选品右侧显示中心勾图例')
  assert.equal(await legend.getAttribute('title'), '家具中心紫色勾表示该家具已选品')

  const inspect = () => glyphs.evaluateAll(items => items.map(item => {
    const shapes = [...item.querySelectorAll('path, rect, ellipse, circle')]
    const tintShapeCount = shapes.filter(shape => {
      const css = getComputedStyle(shape)
      return css.fill === 'rgb(243, 237, 248)' && Number(css.fillOpacity) === 1
    }).length
    const whiteShapeCount = shapes.filter(shape => {
      const css = getComputedStyle(shape)
      return css.fill === 'rgb(255, 255, 255)' && Number(css.fillOpacity) === 1
    }).length
    return {
      id: item.closest('[data-id]')?.getAttribute('data-id'),
      template: item.closest('svg')?.getAttribute('data-furniture-template'),
      productSelected: item.classList.contains('product-selected'),
      tintShapeCount,
      whiteShapeCount,
    }
  }))
  const unselected = await inspect()
  assert.equal(unselected.length, templates.length, '每个注册模板都必须在设计画布实际渲染')
  assert.deepEqual(new Set(unselected.map(item => item.id)), new Set(templates.map(template => template.id)), '不得绕过统一家具渲染入口')
  assert.deepEqual(unselected.filter(item => item.productSelected || item.tintShapeCount > 0), [], '未选品家具不得显示淡紫底')
  assert.deepEqual(unselected.filter(item => item.whiteShapeCount === 0), [], '全部未选品注册模板必须显示不透明白底')
  assert.equal(await badges.count(), 0, '全部单件且未选品时不显示角标')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    for (const item of store.objects.filter(object => object.kind === 'furniture')) item.productId = 'APPLIED'
    store.saveLocal()
  })
  await badges.first().waitFor()
  await page.waitForFunction(expected => document.querySelectorAll('[data-testid^="furniture-selection-badge-"]').length === expected, templates.length + 1)
  const selected = await inspect()
  assert.deepEqual(selected.filter(item => !item.productSelected || item.tintShapeCount === 0), [], '全部已选品模板必须实际显示不透明淡紫底')
  assert.deepEqual(new Set(await badges.evaluateAll(items => items.map(item => item.getAttribute('data-furniture-id')))), new Set([...templates.map(template => template.id), fallbackId]), '全部注册模板、识别来源家具和无模板家具都显示中心勾')
  assert.ok(await badges.evaluateAll(items => items.every(item => item.closest('[data-testid="furniture-status-badges"]'))), '选品勾与组号必须共用独立覆盖层')
  const statusOverlay = canvas.getByTestId('furniture-status-badges')
  assert.equal(await statusOverlay.evaluate(el => el.closest('[data-testid="office-scene-board"]') === null), true, '覆盖层使用画布视口坐标')
  assert.ok(await badges.evaluateAll(items => items.every(item => item.textContent.trim() === '✓')), '无组号的已选品单件只显示勾')
  const fallbackClasses = await canvas.locator(`[data-id="${fallbackId}"] > div`).evaluate(el => [...el.classList])
  assert.ok(fallbackClasses.includes('bg-accent-tint'), '无模板已选品家具显示不透明淡紫底')

  const targetId = templates[Math.floor(templates.length / 2)].id
  const target = canvas.locator(`[data-id="${targetId}"]`)
  const targetBadge = page.getByTestId(`furniture-selection-badge-${targetId}`)
  assert.equal(await targetBadge.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(129, 70, 183)', '已选角标恢复原紫色 bg-accent')
  async function setTargetTransform(rotation, mirrorX = false) {
    await page.evaluate(({ targetId, rotation, mirrorX }) => {
      const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
      const item = store.objects.find(object => object.id === targetId)
      item.rotation = rotation
      item.mirrorX = mirrorX
      store.saveLocal()
    }, { targetId, rotation, mirrorX })
    const expected = `${rotation ? `rotate(${rotation}deg) ` : ''}${mirrorX ? 'scaleX(-1)' : ''}`.trim()
    await page.waitForFunction(({ targetId, expected }) => (document.querySelector(`[data-id="${targetId}"]`)?.style.transform || '') === expected, { targetId, expected })
  }
  async function assertBadgeCentered(id, badge, label) {
    const [furnitureBox, badgeBox] = await Promise.all([canvas.locator(`[data-id="${id}"]`).boundingBox(), badge.boundingBox()])
    assert.ok(furnitureBox && badgeBox, `${label}：家具和角标都必须实际可见`)
    assert.ok(Math.abs(badgeBox.x + badgeBox.width / 2 - (furnitureBox.x + furnitureBox.width / 2)) <= 1.5, `${label}：角标中心与家具中心一致`)
    assert.ok(Math.abs(badgeBox.y + badgeBox.height / 2 - (furnitureBox.y + furnitureBox.height / 2)) <= 1.5, `${label}：角标不随旋转跳动`)
    assert.ok(Math.abs(badgeBox.height - 18) <= 0.5, `${label}：角标保持上一版 18px 屏幕高度`)
    const orientation = await badge.evaluate(el => {
      const viewport = el.closest('[data-testid="office-design-canvas"]')
      const matrix = new DOMMatrix()
      for (let node = el; node && node !== viewport; node = node.parentElement) {
        const transform = getComputedStyle(node).transform
        if (transform !== 'none') matrix.preMultiplySelf(new DOMMatrix(transform))
      }
      return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d }
    })
    assert.ok(Math.abs(orientation.b) < 0.00001 && Math.abs(orientation.c) < 0.00001 && orientation.a > 0 && orientation.d > 0, `${label}：勾和组号自身不得旋转或镜像`)
  }
  async function setCanvasZoom(percent) {
    await page.getByRole('slider', { name: '画布缩放百分比' }).evaluate((el, value) => {
      el.value = String(value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }, percent)
    await page.waitForFunction(value => document.querySelector('input[aria-label="画布缩放百分比"]')?.value === String(value), percent)
  }

  await target.click()
  await page.waitForFunction(targetId => document.querySelector(`[data-id="${targetId}"] .manual-furniture-glyph`)?.classList.contains('selected'), targetId)
  assert.equal(await target.locator('.manual-furniture-glyph').evaluate(el => getComputedStyle(el).stroke), 'rgb(48, 111, 203)', '当前选中家具保留蓝描边')
  const selectedFill = await target.locator('.manual-furniture-glyph').evaluate(el => ({ fill: getComputedStyle(el).fill, fillOpacity: getComputedStyle(el).fillOpacity }))
  assert.deepEqual(selectedFill, { fill: 'rgb(243, 237, 248)', fillOpacity: '1' }, '当前选中后仍是不透明浅绿填充，不得变成透明线框')
  assert.equal(await targetBadge.count(), 1, '当前选中不清除中心勾')

  for (const rotation of [45, 90, 180]) {
    await setTargetTransform(rotation)
    await assertBadgeCentered(targetId, targetBadge, `家具旋转 ${rotation}°`)
  }
  await setTargetTransform(180, true)
  await assertBadgeCentered(targetId, targetBadge, '家具旋转并水平镜像')
  for (const percent of [10, 50, 100, 200]) {
    await setCanvasZoom(percent)
    await assertBadgeCentered(targetId, targetBadge, `画布缩放 ${percent}%`)
  }
  await setCanvasZoom(100)
  await page.getByRole('button', { name: '旋转场景视图', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="office-scene-board"]')?.getAttribute('data-view-rotation') === '90')
  await assertBadgeCentered(targetId, targetBadge, '画布视角旋转 90°')
  const previousZoom = await page.evaluate(() => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom)
  await page.getByRole('button', { name: '放大画布', exact: true }).click()
  await page.waitForFunction(previous => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office').zoom !== previous, previousZoom)
  await assertBadgeCentered(targetId, targetBadge, '画布旋转并放大后')
  await setCanvasZoom(10)
  const [viewportBox, beforePan] = await Promise.all([canvas.boundingBox(), target.boundingBox()])
  assert.ok(viewportBox && beforePan)
  const startX = viewportBox.x + viewportBox.width / 2
  const startY = viewportBox.y + viewportBox.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(startX + 75, startY + 35, { steps: 6 })
  await page.mouse.up({ button: 'middle' })
  const afterPan = await target.boundingBox()
  assert.ok(afterPan && Math.abs(afterPan.x - beforePan.x - 75) <= 1 && Math.abs(afterPan.y - beforePan.y - 35) <= 1, '中键拖动使旋转后的画布平移')
  await assertBadgeCentered(targetId, targetBadge, '旋转后以 10% 缩放平移画布')
  await page.getByRole('button', { name: '复位场景视图', exact: true }).click()
  await page.getByRole('button', { name: '适屏', exact: true }).click()
  await setTargetTransform(45)
  await assertBadgeCentered(targetId, targetBadge, '最终截图状态')
  if (process.env.FURNITURE_BADGE_SCREENSHOT) await page.screenshot({ path: process.env.FURNITURE_BADGE_SCREENSHOT, fullPage: true })

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = store.objects.find(object => object.kind === 'zone')
    store.objects = [
      { ...zone, w: 14000, h: 10000, polygon: [[0, 0], [14000, 0], [14000, 10000], [0, 10000]] },
      { id: 'DYNAMIC-A', kind: 'furniture', zoneId: 'Z', furnitureTemplateId: 'chair-office', label: '动态椅', x: 6200, y: 4650, w: 650, h: 650, rotation: 0, productId: 'APPLIED', layoutConfirmed: true },
    ]
    store.saveLocal()
  })
  const singleA = page.getByTestId('furniture-selection-badge-DYNAMIC-A')
  const groupA = page.getByTestId('furniture-group-badge-DYNAMIC-A')
  const groupB = page.getByTestId('furniture-group-badge-DYNAMIC-B')
  await singleA.waitFor()
  assert.equal((await singleA.textContent()).trim(), '✓', '单件已选品只显示中心勾')
  assert.equal(await groupA.count(), 0, '单件槽位不显示组号')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const first = store.objects.find(object => object.id === 'DYNAMIC-A')
    store.objects.push({ ...first, id: 'DYNAMIC-B', x: first.x + 2000, productId: '' })
    store.saveLocal()
  })
  await groupA.waitFor()
  assert.equal((await groupA.textContent()).trim(), '✓ 1-1', '同组第一件已选品自动显示勾加组号')
  assert.equal((await groupB.textContent()).trim(), '1-2', '同组第二件未选品只显示组号')
  assert.equal(await singleA.count(), 0, '成组后不重复显示单件勾角标')
  await assertBadgeCentered('DYNAMIC-A', groupA, '同组已选品角标')
  await assertBadgeCentered('DYNAMIC-B', groupB, '同组未选品角标')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(object => object.id === 'DYNAMIC-B').productId = 'APPLIED'
    store.saveLocal()
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="furniture-group-badge-DYNAMIC-B"]')?.textContent.trim() === '✓ 1-2')
  assert.equal((await groupA.textContent()).trim(), '✓ 1-1', '同组选品逐件关联，不改变另一件角标')

  await page.setViewportSize({ width: 1800, height: 960 })
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const first = store.objects.find(object => object.id === 'DYNAMIC-A')
    const second = store.objects.find(object => object.id === 'DYNAMIC-B')
    second.x = first.x + 840
    store.saveLocal()
  })
  await page.getByRole('button', { name: '适屏', exact: true }).click()
  await setCanvasZoom(50)
  const [chairA, chairB] = await Promise.all(['DYNAMIC-A', 'DYNAMIC-B'].map(id => canvas.locator(`[data-id="${id}"]`).boundingBox()))
  assert.ok(chairA && chairB && chairA.x + chairA.width < chairB.x, '50% 缩放时两把办公椅互不重叠')

  async function groupNumberBox(badge, number) {
    return badge.evaluate((element, groupNumber) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent.indexOf(groupNumber)
        if (start < 0) continue
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + groupNumber.length)
        const { left, right } = range.getBoundingClientRect()
        return { left, right }
      }
      return null
    }, number)
  }
  async function assertDenseBadgeNumbers(expectedFirst) {
    assert.equal((await groupA.textContent()).trim(), expectedFirst)
    assert.equal((await groupB.textContent()).trim(), '✓ 1-2')
    const [boxA, boxB, numberA, numberB] = await Promise.all([
      groupA.boundingBox(), groupB.boundingBox(), groupNumberBox(groupA, '1-1'), groupNumberBox(groupB, '1-2'),
    ])
    assert.ok(boxA && boxB && numberA && numberB, '密集排布仍显示两个完整组号')
    assert.ok(numberA.right <= boxB.x && numberB.left >= boxA.x + boxA.width,
      `50% 缩放时相邻角标底色不得遮挡组号，实际边界 ${JSON.stringify({ boxA, boxB, numberA, numberB })}`)
  }
  await assertDenseBadgeNumbers('✓ 1-1')
  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(object => object.id === 'DYNAMIC-A').productId = ''
    store.saveLocal()
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="furniture-group-badge-DYNAMIC-A"]')?.textContent.trim() === '1-1')
  await assertDenseBadgeNumbers('1-1')

  await page.evaluate(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    store.objects.find(object => object.id === 'DYNAMIC-A').productId = 'APPLIED'
    store.objects = store.objects.filter(object => object.id !== 'DYNAMIC-B')
    store.saveLocal()
  })
  await singleA.waitFor()
  assert.equal((await singleA.textContent()).trim(), '✓', '组内只剩一件后自动恢复单件勾')
  assert.equal(await groupA.count(), 0, '组号随单件槽位消失')
  assert.deepEqual(pageErrors, [])
  console.log(`PASS: ${templates.length} templates plus fallback use opaque accent-tint fills and fixed 18px purple badges; dynamic grouping, dense group numbers at 50%, mixed selection, 10/50/100/200% zoom, rotation, mirror, panning and legend verified`)
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
