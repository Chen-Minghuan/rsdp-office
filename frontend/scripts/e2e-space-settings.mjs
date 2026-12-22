import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// SPACE-001 房间设置面板独立回归：空间核对主脚本在主线基线的「去校准」断言即中断，无法覆盖本功能。
const cwd = fileURLToPath(new URL('../', import.meta.url))
const reservation = createServer()
await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
const port = reservation.address().port
await new Promise(resolve => reservation.close(resolve))
const baseUrl = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['.output/server/index.mjs'], {
  cwd, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1' }, stdio: 'ignore',
})
let browser
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(baseUrl)).ok) break } catch {}
    if (attempt >= 75 || app.exitCode !== null) throw new Error('请先执行 pnpm build；独立预览服务未就绪')
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'USER' } } }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  const previewUrl = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 10000 10000"><rect width="10000" height="10000" fill="white"/><rect x="1000" y="1000" width="6000" height="4000" fill="none" stroke="black" stroke-width="40"/></svg>').toString('base64')
  const cadSource = {
    analysisId: 'SETTINGS-CAD', status: 'awaiting_confirm', inputMode: 'cad', geometrySource: 'cad_geometry', sourceName: '房间设置.dxf',
    unitResolution: { canonicalUnit: 'mm', confirmed: true },
    previewBounds: { minX: 10000, minY: -5000, maxX: 20000, maxY: 5000 }, previewUrl,
    rooms: [
      { roomId: 'SET-RECT', label: '开放办公区', roomType: 'OPEN_OFFICE', geometrySource: 'cad_geometry', polygon: [[11000, 4000], [17000, 4000], [17000, 0], [11000, 0]] },
      { roomId: 'SET-SECOND', label: '主管办公室', roomType: 'EXECUTIVE_OFFICE', geometrySource: 'cad_geometry', polygon: [[11000, -1000], [17000, -1000], [17000, -4000], [11000, -4000]] },
      { roomId: 'SET-L', label: 'L 形会议区', roomType: 'MEETING_ROOM', geometrySource: 'cad_geometry', polygon: [[18000, 4000], [19500, 4000], [19500, 2500], [18800, 2500], [18800, 0], [18000, 0]] },
    ],
  }
  const uncalibratedSource = {
    analysisId: 'SETTINGS-UNC', status: 'awaiting_confirm', sourceName: '未校准.png', inputMode: 'image', previewUrl,
    previewBounds: { minX: 0, minY: 0, maxX: 1100, maxY: 600 },
    unitResolution: { canonicalUnit: 'px', confirmed: false },
    rooms: [{ roomId: 'UNC-1', label: '待校准房间', roomType: 'OPEN_OFFICE', polygon: [[100, 100], [700, 100], [700, 500], [100, 500]], geometrySource: 'ai_vision' }],
  }
  const categoryRules = new Map([['展陈区', { name: '展陈区', available: true, generation: null, color: '#3D6E86' }]])
  const categoryPosts = []
  let categoryGeneration = 0
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/office/projects') return route.fulfill({ json: { code: 200, data: [{
      projectId: 'OFFICE-PROJECT-001', name: '房间设置测试',
      leader: { userId: 'MOCK-USER', role: 'LEADER', permissions: ['READ', 'EDIT'] },
      floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '一层' }],
    }] } })
    if (path === '/api/v1/floor-plan/SETTINGS-CAD') return route.fulfill({ json: { code: 200, data: cadSource } })
    if (path === '/api/v1/floor-plan/SETTINGS-UNC') return route.fulfill({ json: { code: 200, data: uncalibratedSource } })
    if (path.endsWith('/space-categories') && route.request().method() === 'GET') {
      return route.fulfill({ json: { code: 200, data: [...categoryRules.values()] } })
    }
    if (path.endsWith('/space-categories') || path.endsWith('/space-categories/remove')) {
      const { name } = route.request().postDataJSON()
      categoryPosts.push({ path, body: { name } })
      const available = !path.endsWith('/remove')
      const generation = available ? categoryRules.get(name)?.generation ?? null : 'category-' + ++categoryGeneration
      const rule = { name, available, generation }
      categoryRules.set(name, rule)
      return route.fulfill({ json: { code: 200, data: rule } })
    }
    if (path.endsWith('/canvas/cart-transaction') && route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: {
        canvas: { ...body.canvas, projectId: 'OFFICE-PROJECT-001', schemeToken: 'MOCK-SCHEME-' + body.canvas.revision }, cart: body.cart,
      } }) })
    }
    const data = path.endsWith('/OFFICE-PROJECT-001') || path.endsWith('/canvas') ? null : []
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data }) })
  })

  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('rsdp-office-v01:MOCK-USER:OFFICE-PROJECT-001')))
  const storedZone = async id => (await stored()).objects.find(object => object.id === id)
  const choose = name => page.locator('.review-rooms').getByRole('button', { name: '选择空间 ' + name, exact: true }).click()
  const form = page.getByTestId('label-inline')
  const openPanel = async name => {
    if (name) await choose(name)
    // 名称标签只在「编辑轮廓」模式可点；普通选择模式保持只读。
    if (await page.getByTestId('edit-bar').count() === 0) await page.getByRole('button', { name: '编辑轮廓', exact: true }).click()
    await page.locator('.space-label-editable').click()
    await form.waitFor()
  }
  const save = () => form.getByRole('button', { name: '保存', exact: true }).click()
  const cancel = () => form.getByRole('button', { name: '放弃未保存的名称编辑并关闭', exact: true }).click()
  const pickCategory = async value => {
    await form.getByTestId('label-category-trigger').click()
    await form.getByTestId('label-category-option-' + value).click()
  }
  const selectedArea = () => page.locator('.review-room-item.selected .review-room-area').innerText()

  await page.goto(baseUrl + '/canvas?analysisId=SETTINGS-CAD', { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()

  // 面板字段与默认值
  await openPanel('开放办公区')
  await form.getByText('房间设置', { exact: true }).waitFor()
  assert.equal(await form.getByTestId('label-width-input').inputValue(), '6000', '开间读取实际长边')
  assert.equal(await form.getByTestId('label-depth-input').inputValue(), '4000', '进深读取实际宽边')
  assert.equal(await form.getByTestId('label-height-input').inputValue(), '2800', '旧空间净高度默认 2800')
  await form.getByTestId('label-name-toggle').click()
  assert.ok(await form.getByTestId('label-name-options').getByRole('option', { name: '主管办公室', exact: true }).count(), '名称候选来自当前楼层已有房间')
  await form.getByTestId('label-name-toggle').click()
  if (process.env.SPACE_SETTINGS_SHOT) await page.screenshot({ path: process.env.SPACE_SETTINGS_SHOT, fullPage: true })
  await page.keyboard.press('Escape')
  await form.waitFor({ state: 'detached' })

  // 步进：以当前输入值为基准，不取整；取消不落库
  await openPanel()
  await form.getByTestId('label-width-input').fill('4505')
  await form.getByTestId('label-width-up').click()
  assert.equal(await form.getByTestId('label-width-input').inputValue(), '4515', '开间 +10mm')
  await form.getByTestId('label-width-down').click()
  await form.getByTestId('label-width-down').click()
  assert.equal(await form.getByTestId('label-width-input').inputValue(), '4495', '开间 -10mm')
  await form.getByTestId('label-depth-up').click()
  assert.equal(await form.getByTestId('label-depth-input').inputValue(), '4010', '进深 +10mm')
  await form.getByTestId('label-height-up').click()
  assert.equal(await form.getByTestId('label-height-input').inputValue(), '2810', '净高度 +10mm')
  await cancel()
  assert.equal((await storedZone('SET-RECT')).actualWidthMm ?? 6000, 6000, '取消后开间不变')
  assert.equal((await storedZone('SET-RECT')).clearHeightMm, undefined, '取消后净高度不写入')

  // 功能分区不写回标准用途；尺寸保存联动面积
  await openPanel()
  await pickCategory('FUNC:MEETING')
  assert.equal(await form.locator('.label-select-text').innerText(), '会议区', '功能分区下拉显示功能分区文案')
  await form.getByTestId('label-width-input').fill('5000')
  await save()
  await form.waitFor({ state: 'detached' })
  assert.equal((await storedZone('SET-RECT')).zoneType, 'OPEN_OFFICE', '功能分区不改变标准用途')
  assert.equal((await storedZone('SET-RECT')).displayCategory, 'FUNC:MEETING')
  assert.equal((await storedZone('SET-RECT')).actualWidthMm, 5000, '开间保存写回几何')
  assert.equal(await selectedArea(), '20.0 m²', '面积随几何联动')

  // 自定义分类 + 净高度：不改变平面几何
  await openPanel()
  await form.getByTestId('label-height-input').fill('3200')
  await form.getByTestId('label-category-trigger').click()
  await form.getByTestId('label-custom-category-add').click()
  await form.getByTestId('label-custom-category-input').fill('贵宾接待')
  await form.getByTestId('label-custom-category-confirm').click()
  await save()
  await form.waitFor({ state: 'detached' })
  const customized = await storedZone('SET-RECT')
  assert.equal(customized.displayCategory, 'CUSTOM:贵宾接待', '自定义功能分区已保存')
  assert.equal(customized.zoneType, 'OPEN_OFFICE', '自定义功能分区保留原标准用途')
  assert.equal(customized.clearHeightMm, 3200, '净高度按空间保存')
  assert.ok(customized.displayCategoryColor, '自定义分类保存创建时分配的基色')
  assert.equal(customized.actualWidthMm, 5000, '净高度与分类不改变平面尺寸')
  assert.equal(await selectedArea(), '20.0 m²', '净高度不影响面积')

  // 刷新后仍保留，候选由楼层内空间派生
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 开放办公区', exact: true }).waitFor()
  assert.equal((await storedZone('SET-RECT')).displayCategory, 'CUSTOM:贵宾接待', '刷新后自定义分类保留')
  await openPanel('开放办公区')
  assert.equal(await form.getByTestId('label-height-input').inputValue(), '3200', '刷新后读取已保存净高度')
  await form.getByTestId('label-category-trigger').click()
  await form.getByTestId('label-category-option-CUSTOM:贵宾接待').waitFor()
  await page.keyboard.press('Escape')

  // 同一分类整层同色块
  await openPanel('主管办公室')
  await pickCategory('FUNC:MEETING')
  await save()
  const canvasFill = spaceId => page.locator(`[data-layer="design"] > [data-space-id="${spaceId}"] > path`).first().getAttribute('fill')
  const customFill = await canvasFill('SET-RECT')
  assert.ok(customFill, '画布按展示分类填充颜色')
  assert.notEqual(await canvasFill('SET-SECOND'), customFill, '不同展示分类使用不同色块')
  await openPanel('主管办公室')
  await pickCategory('CUSTOM:贵宾接待')
  await save()
  assert.equal(await canvasFill('SET-SECOND'), customFill, '整层同一展示分类使用一致色块')
  assert.equal((await storedZone('SET-SECOND')).displayCategoryColor, customized.displayCategoryColor, '同分类房间复用同一持久化基色')

  // 改功能分区时保留标准用途、已确认排版与复核凭据。
  await page.evaluate(() => {
    const office = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    const zone = office.zones.find(item => item.id === 'SET-RECT')
    zone.reviewConfirmation = { status: 'CONFIRMED', confirmSource: 'MANUAL', confirmedCanvasRevision: office.canvasRevision }
    office.addObject({
      id: 'CONFIRMED-SET-DESK', kind: 'furniture', zoneId: zone.id, x: zone.x + 1000, y: zone.y + 1000,
      w: 1200, h: 600, rotation: 0, label: '办公桌', furnitureTemplateId: 'desk-straight', layoutConfirmed: true,
    })
  })
  const beforeDisplayEdit = await storedZone('SET-RECT')
  assert.equal((await storedZone('CONFIRMED-SET-DESK')).layoutConfirmed, true)
  await openPanel('开放办公区')
  await form.getByTestId('label-category-trigger').click()
  await form.getByTestId('label-custom-category-add').click()
  await form.getByTestId('label-custom-category-input').fill('安静工作区')
  await form.getByTestId('label-custom-category-confirm').click()
  await save()
  await form.waitFor({ state: 'detached' })
  const displayEdited = await storedZone('SET-RECT')
  assert.equal(displayEdited.displayCategory, 'CUSTOM:安静工作区')
  assert.equal(displayEdited.zoneType, 'OPEN_OFFICE')
  assert.deepEqual(displayEdited.polygon, beforeDisplayEdit.polygon)
  assert.deepEqual(displayEdited.reviewConfirmation, beforeDisplayEdit.reviewConfirmation, '只改展示分类保留复核凭据')
  assert.equal((await storedZone('CONFIRMED-SET-DESK')).layoutConfirmed, true, '只改展示分类保留已确认排版')

  await openPanel('开放办公区')
  await form.getByTestId('label-category-trigger').click()
  await form.getByTestId('label-category-option-CUSTOM:展陈区').waitFor()
  assert.equal(await form.getByTestId('label-category-delete-FUNC:OFFICE').count(), 0, '内置功能分区没有删除按钮')
  assert.equal(await form.getByTestId('label-category-delete-CUSTOM:展陈区').count(), 1, '项目其他楼层的自定义分类带删除按钮')
  assert.equal(await form.getByTestId('label-category-delete-CUSTOM:安静工作区').count(), 1, '新增的自定义分类带删除按钮')
  await form.getByTestId('label-category-delete-CUSTOM:安静工作区').click()
  await form.getByTestId('label-category-option-CUSTOM:安静工作区').waitFor({ state: 'detached' })
  assert.match(await form.locator('.label-select-text').innerText(), /其他区/, '删除当前功能分区后回到其他区')
  const archived = await storedZone('SET-RECT')
  assert.equal(archived.displayCategory, undefined, '删除的分类内空间自动归回内置分类')
  assert.equal(archived.zoneType, 'OPEN_OFFICE')
  assert.equal(archived.clearHeightMm, 3200)
  assert.deepEqual(archived.polygon, displayEdited.polygon)
  assert.deepEqual(archived.reviewConfirmation, displayEdited.reviewConfirmation)
  assert.equal((await storedZone('CONFIRMED-SET-DESK')).layoutConfirmed, true)
  assert.ok(categoryPosts.some(item => item.path.endsWith('/remove') && item.body.name === '安静工作区'), '删除自定义分类调用删除接口')
  await form.getByTestId('label-custom-category-add').click()
  await form.getByTestId('label-custom-category-input').fill('安静工作区')
  await form.getByTestId('label-custom-category-confirm').click()
  await save()
  await form.waitFor({ state: 'detached' })
  assert.equal((await storedZone('SET-RECT')).displayCategory, 'CUSTOM:安静工作区', '房间设置重新新增分类并赋给当前空间')
  assert.equal((await storedZone('SET-RECT')).displayCategoryGeneration, 'category-1', '同名重建采用新代次')

  // 三档窗口：面板不被画布边缘裁切（真实鼠标打开，非设值）
  for (const width of [768, 1024, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    await openPanel()
    const box = await form.boundingBox()
    const canvasBox = await page.getByRole('img', { name: '空间核对画布', exact: true }).boundingBox()
    assert.ok(box.x >= canvasBox.x - 1, `${width}px 下面板左侧不越出画布`)
    assert.ok(box.x + box.width <= canvasBox.x + canvasBox.width + 1, `${width}px 下面板右侧不越出画布`)
    assert.ok(box.y + box.height <= canvasBox.y + canvasBox.height + 24, `${width}px 下面板底部不被裁切`)
    await cancel()
  }

  // 异形空间：尺寸只读并提示走轮廓编辑
  await openPanel('L 形会议区')
  assert.equal(await form.getByTestId('label-width-input').isDisabled(), true, '异形空间不允许数值缩放')
  assert.equal(await form.getByTestId('label-width-up').isDisabled(), true, '异形空间禁用步进')
  assert.match(await form.locator('.label-inline-hint').innerText(), /异形空间/, '异形空间给出参考值说明')
  assert.equal(await form.getByTestId('label-height-input').isDisabled(), false, '异形空间仍可填写净高度')
  await cancel()

  await openPanel('L 形会议区')
  await pickCategory('FUNC:LOGISTICS')
  await save()
  await form.waitFor({ state: 'detached' })
  assert.equal((await storedZone('SET-L')).displayCategory, 'FUNC:LOGISTICS')
  assert.equal((await storedZone('SET-L')).zoneType, 'MEETING_ROOM', '功能分区不写回标准用途')

  // 未校准：尺寸禁用且不把源单位当毫米
  await page.goto(baseUrl + '/canvas?analysisId=SETTINGS-UNC', { waitUntil: 'networkidle' })
  await page.locator('.review-rooms').getByRole('button', { name: '选择空间 待校准房间', exact: true }).waitFor()
  await openPanel('待校准房间')
  assert.equal(await form.getByTestId('label-width-input').isDisabled(), true, '未校准禁用尺寸编辑')
  assert.equal(await form.getByTestId('label-width-input').inputValue(), '', '未校准不伪造毫米尺寸')
  assert.match(await form.locator('.label-inline-hint').innerText(), /待校准/, '未校准给出校准提示')
  await form.getByTestId('label-height-input').fill('3000')
  await save()
  assert.equal((await storedZone('UNC-1')).clearHeightMm, 3000, '未校准空间也可保存净高度')

  assert.deepEqual(errors, [], '页面无运行错误')
  console.log('房间设置与功能分区管理 UI 回归通过，覆盖保存回读、跨楼层候选、删除回到其他区、同名重建、配色、几何与确认状态。使用模拟 API。')
} finally {
  try { await browser?.close() } finally {
    if (app.exitCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited }
  }
}
