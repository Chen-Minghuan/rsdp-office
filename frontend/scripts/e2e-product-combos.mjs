import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })

const products = Object.fromEntries(Array.from({ length: 6 }, (_, index) => {
  const id = `P${index + 1}`
  return [id, {
    rspuId: id,
    rspuCode: `RSPU-${index + 1}`,
    productName: `测试商品${index + 1}号`,
    primaryImageUrl: null,
    retailPrice: 100 * (index + 1),
    status: 'active',
    updatedAt: '2026-11-20T10:00:00',
  }]
}))
const dealerUser = { userId: 'DEALER-1', username: 'dealer', displayName: '开发经销商主号', role: 'DEALER', workspaceType: 'DEALER' }

async function assertDialogCentered(dialog, name) {
  const box = await dialog.boundingBox()
  assert.ok(box, `${name}应可见`)
  const viewport = dialog.page().viewportSize()
  assert.ok(viewport, `${name}应有视口尺寸`)
  const tolerance = 2
  assert.ok(Math.abs(box.x + box.width / 2 - viewport.width / 2) <= tolerance,
    `${name}应水平居中：${JSON.stringify({ box, viewport })}`)
  assert.ok(Math.abs(box.y + box.height / 2 - viewport.height / 2) <= tolerance,
    `${name}应垂直居中：${JSON.stringify({ box, viewport })}`)
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + tolerance
    && box.y + box.height <= viewport.height + tolerance, `${name}不能超出视口：${JSON.stringify({ box, viewport })}`)
}

function bundleDto(combo) {
  return {
    bundleId: combo.bundleId,
    name: combo.name,
    revision: combo.revision,
    personalFavorite: !!combo.personalFavorite,
    projectFavoriteIds: [...(combo.projectFavoriteIds || [])],
    items: combo.items.map(item => ({
      ...item,
      name: products[item.rspuId]?.productName ?? item.name ?? null,
      available: !!products[item.rspuId],
      variant: '默认规格',
      imageUrl: null,
    })),
  }
}

async function openPage(initialCombos = []) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const state = { combos: initialCombos.map(combo => ({ ...combo, personalFavorite: !!combo.personalFavorite, projectFavoriteIds: [...(combo.projectFavoriteIds || [])] })), activeUser: dealerUser, renders: {}, bundleFolders: {}, folders: [{ folderId: 'F1', name: '我的喜欢', itemCount: 0, defaultFolder: true, selected: false }], tags: {}, tagSaves: [], saves: [], renderSaves: [], favoriteSaves: [], deleted: [], listReads: 0, bundleFolderReads: 0 }
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: state.activeUser } }))
  await context.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const respond = data => route.fulfill({ json: { code: 200, message: '成功', data } })
    const reject = message => route.fulfill({ json: { code: 400, message, data: null } })
    if (path === '/api/v1/office/product-bundles' && request.method() === 'GET') {
      state.listReads += 1
      return respond(state.combos.map(bundleDto))
    }
    if (path === '/api/v1/office/product-bundles/render-models' && request.method() === 'GET') {
      const definitions = [
        ['qwen-image-3.0', '百炼 Qwen', 'dashscope', false],
        ['MiniMax-H3-Image', 'MiniMax H3', 'minimax', true],
      ]
      return respond({
        models: definitions.map(([id]) => id),
        options: definitions.map(([id, label, format, background]) => ({
          id, label, format, alternateFormat: null,
          capabilities: { fixedScene: false, decoration: false, decorProducts: false, preserveLayout: false, instanceAudit: false, promptExtend: 'DIRECT', seed: false, background, maxReferences: 3 },
        })),
      })
    }
    const renderImageMatch = path.match(/^\/api\/v1\/office\/product-bundles\/([^/]+)\/render\/image$/)
    if (renderImageMatch) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') })
    }
    const renderMatch = path.match(/^\/api\/v1\/office\/product-bundles\/([^/]+)\/render$/)
    if (renderMatch) {
      const combo = state.combos.find(item => item.bundleId === renderMatch[1])
      if (!combo) return reject('组合不存在')
      const empty = () => ({ renderId: '', bundleId: combo.bundleId, bundleRevision: combo.revision, status: 'EMPTY', clientChangeId: '', prompt: '', style: 'modern', angle: 'perspective', lighting: 'daylight', imageUrl: null, errorMessage: null, stale: false, updatedAt: null })
      const itemsKey = () => JSON.stringify(combo.items.map(item => [item.rspuId, item.variantId, item.quantity]))
      if (request.method() === 'GET') {
        const current = state.renders[combo.bundleId] || empty()
        return respond({ ...current, stale: current.status === 'SUCCEEDED' && current.itemsKey !== itemsKey() })
      }
      if (request.method() === 'DELETE') {
        state.renders[combo.bundleId] = empty()
        return respond(state.renders[combo.bundleId])
      }
      if (request.method() === 'PUT') {
        const body = request.postDataJSON()
        if (body.bundleRevision !== combo.revision) return reject('组合已变化，请重新读取后生成')
        if (!body.model) return reject('请先选择生图模型')
        state.renderSaves.push(body)
        state.renders[combo.bundleId] = {
          ...body, renderId: `BPRE-${state.renderSaves.length}`, bundleId: combo.bundleId, status: 'SUCCEEDED', itemsKey: itemsKey(),
          imageUrl: `${path}/image?renderId=${state.renderSaves.length}`, errorMessage: null, stale: false, updatedAt: '2026-12-29T12:00:00',
        }
        return respond(state.renders[combo.bundleId])
      }
    }
    const favoriteFolderMatch = path.match(/^\/api\/v1\/office\/product-bundles\/([^/]+)\/favorite-folders$/)
    if (favoriteFolderMatch) {
      const combo = state.combos.find(item => item.bundleId === favoriteFolderMatch[1])
      if (!combo) return reject('组合不存在')
      if (request.method() === 'GET') {
        state.bundleFolderReads += 1
        return respond(state.bundleFolders[combo.bundleId] || [])
      }
      if (request.method() === 'PUT') {
        const ids = request.postDataJSON().folderIds
        state.bundleFolders[combo.bundleId] = ids
        combo.personalFavorite = ids.length > 0
        return respond(ids)
      }
    }
    const favoriteMatch = path.match(/^\/api\/v1\/office\/product-bundles\/([^/]+)\/favorite$/)
    if (favoriteMatch && request.method() === 'PUT') {
      const combo = state.combos.find(item => item.bundleId === favoriteMatch[1])
      if (!combo) return reject('组合不存在')
      const body = request.postDataJSON()
      if (!body.selected && combo.bundleId === state.rejectUnfavorite) return reject('模拟取消收藏失败')
      if (body.scope === 'PERSONAL') {
        combo.personalFavorite = body.selected
        if (!body.selected) state.bundleFolders[combo.bundleId] = []
      } else {
        const ids = new Set(combo.projectFavoriteIds || [])
        if (body.selected) ids.add(body.projectId)
        else ids.delete(body.projectId)
        combo.projectFavoriteIds = [...ids]
      }
      state.favoriteSaves.push({ bundleId: combo.bundleId, ...body })
      return respond({ bundleId: combo.bundleId, scope: body.scope, projectId: body.projectId || '', selected: body.selected })
    }
    const bundleMatch = path.match(/^\/api\/v1\/office\/product-bundles\/([^/]+)$/)
    if (bundleMatch && request.method() === 'PUT') {
      if (state.saveDelays?.length) await new Promise(resolve => setTimeout(resolve, state.saveDelays.shift()))
      const body = request.postDataJSON()
      const existing = state.combos.find(combo => combo.bundleId === bundleMatch[1])
      if ((body.revision || 0) !== (existing?.revision || 0)) return reject('商品组合已变化，请重新读取后编辑')
      const combo = existing || { bundleId: bundleMatch[1], name: body.name, revision: 0, items: [], personalFavorite: false, projectFavoriteIds: [] }
      combo.name = body.name
      combo.items = body.items.map(item => ({ ...combo.items.find(old => old.rspuId === item.rspuId && old.variantId === item.variantId), ...item }))
      combo.revision = (existing?.revision || 0) + 1
      if (!existing) state.combos.push(combo)
      state.saves.push({ bundleId: combo.bundleId, name: combo.name, revision: combo.revision, items: combo.items })
      return respond(bundleDto(combo))
    }
    if (bundleMatch && request.method() === 'DELETE') {
      const combo = state.combos.find(item => item.bundleId === bundleMatch[1])
      if (!combo) return reject('组合不存在')
      if (Number(url.searchParams.get('revision')) !== combo.revision) return reject('商品组合已变化或不存在')
      state.deleted.push(combo.bundleId)
      state.combos = state.combos.filter(item => item.bundleId !== combo.bundleId)
      return respond(null)
    }
    const productMatch = path.match(/^\/api\/v1\/products\/([^/]+)$/)
    if (productMatch && products[productMatch[1]]) {
      return respond({ variants: [{ variantId: 'V1', displayName: '默认规格', status: 'active' }] })
    }
    if (path === '/api/v1/products/browse/facets') return respond({ localCategories: [], sharedCategories: [], colors: [], sharedUnavailable: false, advanced: { groups: {} } })
    if (path === '/api/v1/products/browse') {
      const rows = Object.values(products).map(product => ({ local: null, shared: product }))
      return respond({
        rows, total: rows.length, catalogTotal: rows.length,
        localTotal: 0, canManageLocal: false, sharedUnavailable: false,
      })
    }
    if (path === '/api/v1/products/page') {
      const term = (url.searchParams.get('search') || '').toLowerCase()
      const rows = Object.values(products).filter(product => !term
        || [product.productName, product.rspuCode, product.rspuId].some(value => value?.toLowerCase().includes(term)))
      return respond({ rows, total: rows.length, catalogTotal: rows.length, activeTotal: rows.length })
    }
    if (path === '/api/v1/products/capabilities') return respond({ managed: false })
    if (path === '/api/v1/office/favorites/folders' && request.method() === 'GET') return respond(state.folders)
    if (path === '/api/v1/office/favorites/folders' && request.method() === 'POST') {
      const body = request.postDataJSON()
      const folder = { folderId: `F${state.folders.length + 1}`, name: body.name, itemCount: 0, defaultFolder: false, selected: false }
      state.folders.push(folder)
      return respond(folder)
    }
    if (path === '/api/v1/office/favorites/folders/order' && request.method() === 'PUT') {
      const ids = request.postDataJSON().folderIds
      state.folders.sort((a, b) => ids.indexOf(a.folderId) - ids.indexOf(b.folderId))
      return respond(null)
    }
    const folderMatch = path.match(/^\/api\/v1\/office\/favorites\/folders\/([^/]+)$/)
    if (folderMatch && request.method() === 'PUT') {
      const folder = state.folders.find(item => item.folderId === folderMatch[1])
      if (!folder) return reject('收藏夹不存在')
      folder.name = request.postDataJSON().name
      return respond(null)
    }
    if (folderMatch && request.method() === 'DELETE') {
      const index = state.folders.findIndex(item => item.folderId === folderMatch[1])
      if (index < 0) return reject('收藏夹不存在')
      state.folders.splice(index, 1)
      for (const id of Object.keys(state.bundleFolders)) state.bundleFolders[id] = state.bundleFolders[id].filter(folderId => folderId !== folderMatch[1])
      return respond(null)
    }
    if (path === '/api/v1/office/favorites/items') return respond([])
    if (path === '/api/v1/office/favorites/tags' && request.method() === 'GET') {
      return respond(Object.entries(state.tags).map(([key, tags]) => {
        const [itemType, itemId] = key.split(':')
        return { itemType, itemId, tags }
      }))
    }
    const tagMatch = path.match(/^\/api\/v1\/office\/favorites\/tags\/(PRODUCT|BUNDLE)\/([^/]+)$/)
    if (tagMatch && request.method() === 'PUT') {
      const tags = request.postDataJSON().tags
      const key = `${tagMatch[1]}:${tagMatch[2]}`
      state.tags[key] = tags
      state.tagSaves.push({ itemType: tagMatch[1], itemId: tagMatch[2], tags })
      return respond({ itemType: tagMatch[1], itemId: tagMatch[2], tags })
    }
    if (path === '/api/v1/office/favorites/product-ids') return respond([])
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true, dealer: true, effectiveVisible: true })
    if (path === '/api/v1/office/projects') return respond([{
      projectId: 'PROJECT-1', name: '组合测试项目', projectName: '组合测试项目', status: 'DESIGNING', canManageStatus: true,
      customerRequirements: '', requirementsRevision: 0, leader: null, collaborators: [], floors: [],
    }])
    return respond(path.endsWith('/workspace/me') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  state.listReads = 0
  return { context, page, errors, state }
}

try {
  const { context, page, errors, state } = await openPage()

  const panel = page.getByTestId('combo-panel')
  await panel.waitFor({ state: 'visible' })
  assert.equal(await panel.getByTestId('combo-card').count(), 0, '初始没有组合卡')

  // 创建：命名弹窗确认后才出现组合卡
  await panel.getByRole('button', { name: '创建新的组合' }).click()
  const nameDialog = page.getByRole('dialog', { name: '命名组合' })
  await nameDialog.getByRole('textbox', { name: '组合名称' }).fill('会议洽谈组合')
  await nameDialog.getByRole('button', { name: '确认', exact: true }).click()
  await nameDialog.waitFor({ state: 'hidden' })
  const card = panel.getByTestId('combo-card').first()
  await card.waitFor({ state: 'visible' })
  assert.match(await card.innerText(), /会议洽谈组合/)
  assert.match(await card.innerText(), /0\/5/)
  assert.equal(state.saves.at(-1).revision, 1, '创建后 revision 从 0 变为 1')

  // 空位＋ → 选品弹窗勾选 3 个商品（默认规格）
  await card.getByRole('button', { name: '添加商品', exact: true }).first().click()
  const picker = page.getByRole('dialog', { name: '选择商品' })
  await picker.getByRole('searchbox', { name: '搜索商品' }).fill('测试商品')
  for (const id of ['P1', 'P2', 'P3']) {
    await picker.getByRole('checkbox', { name: products[id].productName, exact: true }).check()
  }
  await picker.getByRole('button', { name: '确认加入', exact: true }).click()
  await picker.waitFor({ state: 'hidden' })
  assert.match(await card.innerText(), /3\/5/)
  assert.deepEqual(state.saves.at(-1).items.map(item => item.rspuId), ['P1', 'P2', 'P3'])
  assert.equal(state.saves.at(-1).revision, 2)

  // 六格卡片可折叠，商品缩略图直接进入真实详情。
  await card.getByRole('button', { name: '收起组合', exact: true }).click()
  await card.locator('.combo-thumbs').waitFor({ state: 'hidden' })
  await card.getByRole('button', { name: '展开组合', exact: true }).click()
  for (const id of ['P1', 'P2', 'P3']) {
    await card.getByRole('link', { name: `查看${products[id].productName}详情`, exact: true }).waitFor({ state: 'visible' })
  }

  // 连续拖入两件商品：本地用保存结果更新，两件都保留
  await page.getByTestId('product-card-P4').dragTo(card)
  await page.waitForFunction(() => document.querySelector('[data-testid="combo-card"]')?.textContent?.includes('4/5'))
  await page.getByTestId('product-card-P5').dragTo(card)
  await page.waitForFunction(() => document.querySelector('[data-testid="combo-card"]')?.textContent?.includes('5/5'))
  assert.deepEqual(state.saves.at(-1).items.map(item => item.rspuId), ['P1', 'P2', 'P3', 'P4', 'P5'])
  assert.equal(state.listReads, 0, '增删改名不触发整表回拉，无旧列表覆盖问题')

  // 刷新后组合仍在（后端持久化）
  await page.reload({ waitUntil: 'networkidle' })
  const reloadedCard = page.getByTestId('combo-card').first()
  await reloadedCard.waitFor({ state: 'visible' })
  assert.match(await reloadedCard.innerText(), /5\/5/)

  // 超过 5 个：拦截并提示，组合内容不变
  await page.getByTestId('product-card-P6').dragTo(reloadedCard)
  await page.getByText('每个组合最多5个商品', { exact: false }).first().waitFor({ state: 'visible' })
  assert.match(await reloadedCard.innerText(), /5\/5/)
  assert.equal(state.saves.filter(save => save.items.some(item => item.rspuId === 'P6')).length, 0)

  // 重命名：弹窗预填当前名，保存后 revision 递增、商品不变
  await reloadedCard.locator('.combo-name').dblclick()
  const renameDialog = page.getByRole('dialog', { name: '命名组合' })
  const renameInput = renameDialog.getByRole('textbox', { name: '组合名称' })
  assert.equal(await renameInput.inputValue(), '会议洽谈组合')
  await renameInput.fill('洽谈区组合')
  await renameDialog.getByRole('button', { name: '确认', exact: true }).click()
  await renameDialog.waitFor({ state: 'hidden' })
  assert.match(await reloadedCard.innerText(), /洽谈区组合/)
  assert.equal(state.saves.at(-1).name, '洽谈区组合')
  assert.equal(state.saves.at(-1).items.length, 5, '重命名不覆盖商品')

  // 第 6 格是真实生成接口入口；保存提示词和设置，成功后显示返回图片。
  await reloadedCard.getByRole('button', { name: /AI 效果图设置/ }).click()
  const renderDialog = page.getByRole('dialog', { name: 'AI 组合渲染' })
  const renderModel = renderDialog.getByTestId('combo-render-model')
  await renderModel.locator('option[value="MiniMax-H3-Image"]').waitFor({ state: 'attached' })
  assert.equal(await renderModel.inputValue(), '', '打开组合渲染时不自动选择第一个收费模型')
  assert.equal(await renderDialog.getByRole('button', { name: '开始渲染', exact: true }).isDisabled(), true)
  await renderModel.selectOption('MiniMax-H3-Image')
  assert.equal(await renderDialog.getByRole('button', { name: '开始渲染', exact: true }).isEnabled(), true)
  await renderDialog.getByRole('textbox', { name: '渲染提示词' }).fill('自然光办公洽谈区')
  await renderDialog.getByLabel('渲染风格').selectOption('natural')
  await renderDialog.getByLabel('渲染视角').selectOption('wide')
  await renderDialog.getByLabel('渲染光线').selectOption('soft')
  await renderDialog.getByRole('button', { name: '开始渲染', exact: true }).click()
  await renderDialog.locator('.combo-render-preview img').waitFor({ state: 'visible' })
  assert.equal(state.renderSaves.length, 1)
  assert.equal(state.renderSaves[0].prompt, '自然光办公洽谈区')
  assert.equal(state.renderSaves[0].bundleRevision, 5)
  assert.equal(state.renderSaves[0].model, 'MiniMax-H3-Image')
  await renderDialog.getByRole('button', { name: '关闭', exact: true }).click()
  await reloadedCard.locator('.combo-render-tile img').waitFor({ state: 'visible' })

  // 重命名只增加 revision，不应使相同商品组合的效果图失效。
  await reloadedCard.locator('.combo-name').dblclick()
  await renameDialog.getByRole('button', { name: '确认', exact: true }).click()
  await renameDialog.waitFor({ state: 'hidden' })
  await reloadedCard.locator('.combo-render-tile img').waitFor({ state: 'visible' })
  assert.equal(await reloadedCard.getByRole('button', { name: /待更新设置/ }).count(), 0)

  // 新增个人组合收藏：先就近选择分组，再写入真实 folder membership。
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).click()
  const comboGroupPicker = page.getByTestId('personal-group-picker')
  await comboGroupPicker.waitFor()
  await page.keyboard.press('Escape')
  await comboGroupPicker.waitFor({ state: 'hidden' })
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).click()
  await comboGroupPicker.waitFor()
  await panel.getByRole('heading', { name: '自选组合', exact: true }).click()
  await comboGroupPicker.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 375, height: 812 })
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).click()
  await comboGroupPicker.waitFor()
  const pickerBox = await comboGroupPicker.boundingBox()
  assert.ok(pickerBox && pickerBox.x >= 0 && pickerBox.y >= 0 && pickerBox.x + pickerBox.width <= 375 && pickerBox.y + pickerBox.height <= 812,
    `手机分组浮层必须完整位于视口内：${JSON.stringify(pickerBox)}`)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1600, height: 1000 })
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).click()
  await comboGroupPicker.waitFor()
  await comboGroupPicker.getByTestId('personal-group-option').filter({ hasText: '我的喜欢' }).click()
  await comboGroupPicker.waitFor({ state: 'hidden' })
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  assert.deepEqual(state.bundleFolders[state.combos[0].bundleId], ['F1'])
  assert.equal(state.combos[0].personalFavorite, true)
  assert.match(await page.getByTestId('favorite-bundle').innerText(), /洽谈区组合/)

  // 组合收藏条目不弹第一张单图预览，点击后展示整组商品图片。
  await page.getByTestId('favorite-bundle').locator('.favorite-entry-main').hover()
  assert.equal(await page.getByTestId('product-hover-preview').count(), 0)
  await page.getByTestId('favorite-bundle').locator('.favorite-entry-main').click()
  const comboGallery = page.getByRole('dialog', { name: '组合图片' })
  await comboGallery.waitFor()
  await assertDialogCentered(comboGallery, '组合图片')
  assert.equal(await comboGallery.locator('.combo-gallery-grid article').count(), 5)
  await comboGallery.getByRole('button', { name: '关闭组合图片' }).click()

  // 右栏保留分组目录；标签只从收藏条目汇总，不再把分组名称当标签。
  const favoritesRail = page.locator('.catalog-favorites-panel')
  await page.getByTestId('favorite-search').fill('不存在的收藏')
  await page.getByTestId('favorite-bundle').waitFor({ state: 'detached' })
  await page.getByTestId('favorite-search').fill('洽谈区')
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  await page.getByTestId('favorite-search').fill('')
  await page.getByRole('button', { name: '案例', exact: true }).click()
  await page.getByText('暂无案例收藏', { exact: true }).first().waitFor()
  await page.locator('.favorite-type-bar').getByRole('button', { name: '全部', exact: true }).click()
  assert.equal(await favoritesRail.locator('.favorite-group-head').count(), 1)

  await favoritesRail.getByTestId('favorite-add-group').click()
  await favoritesRail.getByTestId('favorite-new-group-name').fill('会议室')
  await favoritesRail.getByTestId('favorite-new-group-name').press('Enter')
  await favoritesRail.locator('.favorite-group-head').filter({ hasText: '会议室' }).waitFor()
  assert.equal(state.folders.find(folder => folder.folderId === 'F2')?.name, '会议室')

  await favoritesRail.getByTestId('favorite-entry-add-tag').click()
  const itemTagDialog = page.getByRole('dialog', { name: '编辑收藏标签' })
  await assertDialogCentered(itemTagDialog, '编辑收藏标签')
  assert.equal(await itemTagDialog.getByTestId('favorite-tag-name').inputValue(), '', '分组名不应自动成为独立标签')
  await itemTagDialog.getByTestId('favorite-tag-name').fill('洽谈区、木质，洽谈区')
  await itemTagDialog.getByTestId('favorite-tag-save').click()
  await itemTagDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(state.tagSaves.at(-1), { itemType: 'BUNDLE', itemId: state.combos[0].bundleId, tags: ['洽谈区', '木质'] })
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="我的喜欢"]').waitFor()
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="洽谈区"]').waitFor()
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="木质"]').click()
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  const railTagToggle = favoritesRail.getByTestId('favorite-tags-toggle')
  const railTagOptions = favoritesRail.getByRole('group', { name: '收藏标签筛选' })
  const railTagLabelBox = await railTagToggle.locator('span').boundingBox()
  const railTagArrowBox = await railTagToggle.locator('svg').boundingBox()
  assert.ok(railTagLabelBox && railTagArrowBox && railTagArrowBox.x - (railTagLabelBox.x + railTagLabelBox.width) <= 8,
    '展开箭头紧跟全部标签文字，不贴到面板最右侧')
  assert.equal(await railTagToggle.getAttribute('aria-expanded'), 'true', '右侧收藏夹标签默认展开')
  await railTagToggle.click()
  assert.equal(await railTagToggle.getAttribute('aria-expanded'), 'false')
  await railTagOptions.waitFor({ state: 'hidden' })
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  await railTagToggle.click()
  assert.equal(await railTagToggle.getAttribute('aria-expanded'), 'true')
  await railTagOptions.waitFor({ state: 'visible' })
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="洽谈区"]').click()
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  await favoritesRail.getByTestId('favorite-tag-all').click()

  const originalFavoriteId = state.combos[0].bundleId
  await favoritesRail.getByRole('button', { name: '编辑收藏洽谈区组合', exact: true }).first().click()
  const editDialog = page.getByRole('dialog', { name: '收藏组合' })
  await editDialog.waitFor()
  assert.equal(await page.getByRole('dialog', { name: '编辑收藏' }).count(), 0, '不再显示中间编辑弹窗')
  await assertDialogCentered(editDialog, '收藏组合')
  const defaultFolder = editDialog.getByRole('checkbox', { name: '我的喜欢', exact: true })
  await defaultFolder.waitFor()
  assert.equal(await defaultFolder.isChecked(), true, '无显式 membership 的旧组合回显默认收藏夹')
  await editDialog.getByRole('checkbox', { name: '会议室', exact: true }).check()
  await editDialog.getByRole('button', { name: '确定收藏（2）', exact: true }).click()
  await editDialog.waitFor({ state: 'hidden' })
  assert.deepEqual([...state.bundleFolders[originalFavoriteId]].sort(), ['F1', 'F2'], '组合与商品一样支持多分组')
  await favoritesRail.getByTestId('favorite-tag-all').click()
  assert.equal(await page.getByTestId('favorite-bundle').count(), 2, '多分组组合在各自分组展示，共享同一份标签')

  await favoritesRail.getByRole('button', { name: '编辑收藏洽谈区组合', exact: true }).first().click()
  await editDialog.getByRole('checkbox', { name: '我的喜欢', exact: true }).uncheck()
  await editDialog.getByRole('button', { name: '确定收藏（1）', exact: true }).click()
  await editDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(state.bundleFolders[originalFavoriteId], ['F2'])
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="我的喜欢"]').waitFor({ state: 'detached' })
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="会议室"]').click()
  await favoritesRail.locator('[data-group-id="F2"]').getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  await favoritesRail.locator('[data-testid="favorite-tag"][data-tag="木质"]').click()
  await favoritesRail.locator('[data-group-id="F2"]').getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  assert.equal(await page.getByTestId('favorite-bundle').count(), 1, '按独立标签筛选后只显示带该标签的条目')
  await favoritesRail.getByTestId('favorite-tag-all').click()
  await favoritesRail.locator('[data-group-id="F2"]').getByTestId('favorite-bundle').waitFor({ state: 'visible' })

  // 打开收藏中心是在产品库上方显示独立三栏工作区，不跳转带工作树的页面。
  await favoritesRail.getByRole('button', { name: '打开收藏中心', exact: true }).click()
  const favoritesCenter = page.getByRole('region', { name: '收藏中心' })
  await favoritesCenter.waitFor()
  assert.equal(new URL(page.url()).pathname, '/products')
  assert.equal(await page.locator('.app-sidebar').count(), 0)
  assert.notEqual(await page.locator('.catalog-split').getAttribute('inert'), null)
  const centerFilters = favoritesCenter.getByRole('complementary', { name: '收藏范围、类型、标签与分组' })
  await centerFilters.getByRole('button', { name: '产品', exact: true }).waitFor()
  assert.equal(await favoritesCenter.locator('.fc-main').getByRole('button', { name: '产品', exact: true }).count(), 0, '内容类型筛选移到收藏中心左栏')
  const centerTagToggle = centerFilters.getByTestId('favorite-center-tags-toggle')
  await centerTagToggle.waitFor()
  assert.equal(await centerTagToggle.getAttribute('aria-expanded'), 'true', '标签默认展开')
  await centerFilters.locator('[data-testid="favorite-center-tag"][data-tag="会议室"]').waitFor()
  await centerFilters.locator('[data-testid="favorite-center-tag"][data-tag="会议室"]').click()
  assert.equal(await favoritesCenter.getByTestId('favorites-center-entry').count(), 1, '收藏中心保留原有标签筛选')
  await centerTagToggle.click()
  assert.equal(await centerTagToggle.getAttribute('aria-expanded'), 'false')
  await centerFilters.getByRole('group', { name: '收藏中心标签筛选' }).waitFor({ state: 'hidden' })
  assert.equal(await favoritesCenter.getByTestId('favorites-center-entry').count(), 1, '收起标签不清空当前筛选')
  await centerTagToggle.click()
  assert.equal(await centerTagToggle.getAttribute('aria-expanded'), 'true')
  await centerFilters.getByRole('group', { name: '收藏中心标签筛选' }).getByRole('button', { name: '全部', exact: true }).click()
  await centerFilters.getByRole('button', { name: '产品', exact: true }).click()
  assert.equal(await favoritesCenter.getByTestId('favorites-center-entry').count(), 0)
  await centerFilters.getByRole('button', { name: '全部', exact: true }).first().click()
  const centerCombo = favoritesCenter.getByTestId('favorites-center-entry').filter({ hasText: '洽谈区组合' })
  await centerCombo.first().click()
  assert.match(await favoritesCenter.locator('.fc-right').innerText(), /条目详情/)
  assert.match(await favoritesCenter.locator('.fc-right').innerText(), /查看组合图片/)
  await favoritesCenter.getByRole('button', { name: '关闭收藏中心', exact: true }).click()
  await favoritesCenter.waitFor({ state: 'hidden' })

  // 手机上的业务弹窗同样相对视口居中，并且完整保留在安全范围内。
  await page.setViewportSize({ width: 375, height: 812 })
  await favoritesRail.getByTestId('favorite-entry-add-tag').click()
  const mobileTagDialog = page.getByRole('dialog', { name: '编辑收藏标签' })
  await assertDialogCentered(mobileTagDialog, '手机编辑收藏标签')
  await mobileTagDialog.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByTestId('favorite-bundle').locator('.favorite-entry-main').click()
  const mobileGallery = page.getByRole('dialog', { name: '组合图片' })
  await assertDialogCentered(mobileGallery, '手机组合图片')
  await mobileGallery.getByRole('button', { name: '关闭组合图片' }).click()
  await favoritesRail.getByRole('button', { name: '编辑收藏洽谈区组合', exact: true }).first().click()
  const mobileEditDialog = page.getByRole('dialog', { name: '收藏组合' })
  await assertDialogCentered(mobileEditDialog, '手机收藏组合')
  await mobileEditDialog.getByRole('button', { name: '取消', exact: true }).click()
  await page.setViewportSize({ width: 1600, height: 1000 })

  // 批量取消收藏走同一真实接口，并同步组合卡状态。
  await page.getByTestId('favorite-batch-toggle').click()
  await page.getByRole('button', { name: '选择洽谈区组合', exact: true }).click()
  await page.getByTestId('favorite-batch-remove').click()
  const batchRemoveDialog = page.getByRole('dialog', { name: '批量取消收藏' })
  await assertDialogCentered(batchRemoveDialog, '批量取消收藏')
  await batchRemoveDialog.getByTestId('favorite-remove-confirm').click()
  await page.getByTestId('favorite-bundle').waitFor({ state: 'detached' })
  assert.equal(state.combos[0].personalFavorite, false)
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).waitFor()
  await page.getByTestId('favorite-batch-toggle').click()

  // 新增项目收藏同样只显示按钮旁的项目菜单，不打开完整收藏弹窗。
  await reloadedCard.getByRole('button', { name: '加入项目收藏', exact: true }).click()
  const comboProjectPicker = page.getByTestId('project-favorite-picker')
  await comboProjectPicker.waitFor()
  assert.equal(await page.getByRole('dialog', { name: '收藏组合' }).count(), 0)
  await comboProjectPicker.getByTestId('project-favorite-option').filter({ hasText: '组合测试项目' }).click()
  await comboProjectPicker.waitFor({ state: 'hidden' })
  assert.equal(state.favoriteSaves.at(-1).projectId, 'PROJECT-1')
  assert.equal(state.combos[0].projectFavoriteIds.includes('PROJECT-1'), true)
  assert.ok(state.bundleFolderReads > 0, '个人收藏读取组合文件夹 membership')
  const folderReadsBeforeProject = state.bundleFolderReads
  const projectTab = favoritesRail.getByRole('button', { name: '项目收藏', exact: true })
  await projectTab.click()
  assert.equal(await projectTab.getAttribute('aria-pressed'), 'true')
  assert.equal(state.bundleFolderReads, folderReadsBeforeProject, '项目收藏不请求个人组合文件夹接口')
  const personalTab = favoritesRail.getByRole('button', { name: '个人收藏', exact: true })
  await personalTab.click()
  assert.equal(await personalTab.getAttribute('aria-pressed'), 'true')

  // 组合复用完整收藏弹窗，在项目页签中直接取消已有项目收藏。
  await reloadedCard.getByRole('button', { name: '加入个人收藏', exact: true }).click()
  await page.getByTestId('personal-group-picker').getByTestId('personal-group-option').filter({ hasText: '我的喜欢' }).click()
  await page.getByTestId('favorite-bundle').waitFor({ state: 'visible' })
  await favoritesRail.getByRole('button', { name: '编辑收藏洽谈区组合', exact: true }).first().click()
  const projectEditDialog = page.getByRole('dialog', { name: '收藏组合' })
  await projectEditDialog.getByRole('tab', { name: '项目收藏', exact: true }).click()
  await projectEditDialog.getByRole('radio', { name: '组合测试项目', exact: true }).check()
  const cancelProjectFavorite = projectEditDialog.getByRole('button', { name: '取消收藏', exact: true })
  await cancelProjectFavorite.waitFor()
  await cancelProjectFavorite.click()
  await projectEditDialog.waitFor({ state: 'hidden' })
  assert.equal(state.favoriteSaves.at(-1).scope, 'PROJECT')
  assert.equal(state.favoriteSaves.at(-1).selected, false)
  assert.equal(state.combos[0].projectFavoriteIds.includes('PROJECT-1'), false)

  // 复制保留名称和商品，不继承个人/项目收藏；管理弹层使用同一批数据。
  const originalId = state.combos[0].bundleId
  await reloadedCard.getByRole('button', { name: '复制组合', exact: true }).click()
  const copyCard = panel.getByTestId('combo-card').filter({ hasText: '洽谈区组合 副本' })
  await copyCard.waitFor({ state: 'visible' })
  assert.equal(await panel.getByTestId('combo-card').count(), 2)
  assert.match(await copyCard.innerText(), /5\/5/)
  const copied = state.combos.find(combo => combo.name === '洽谈区组合 副本')
  assert.deepEqual(copied.items.map(item => item.rspuId), ['P1', 'P2', 'P3', 'P4', 'P5'])
  assert.equal(copied.personalFavorite, false)
  assert.deepEqual(copied.projectFavoriteIds, [])
  assert.equal(state.renders[copied.bundleId], undefined, '复制不继承原组合的 AI 效果图')
  await copyCard.getByRole('button', { name: /AI 效果图设置/ }).waitFor({ state: 'visible' })
  await panel.getByRole('button', { name: '管理', exact: true }).click()
  const manageDialog = page.getByRole('dialog', { name: '自由组合管理' })
  await manageDialog.getByRole('searchbox', { name: '搜索组合' }).fill('副本')
  assert.equal(await manageDialog.locator('.combo-manage-row').count(), 1)
  await manageDialog.getByRole('button', { name: '关闭组合管理' }).click()

  // 增删商品使旧效果图失效，副本图片状态不受影响。
  await reloadedCard.getByRole('button', { name: `移除${products.P5.productName}`, exact: true }).click()
  await reloadedCard.getByRole('button', { name: /待更新设置/ }).waitFor({ state: 'visible' })
  assert.match(await reloadedCard.innerText(), /4\/5/)

  // 左右栏复用空间编辑的拖拽与方向键逻辑，外层网格轨道同步变化。
  const filterColumn = page.locator('.catalog-filter-column')
  const filterBeforeWidth = (await filterColumn.boundingBox()).width
  const filterHandle = page.getByTestId('catalog-filter-resize-handle')
  const filterHandleBox = await filterHandle.boundingBox()
  await page.mouse.move(filterHandleBox.x + 5, filterHandleBox.y + 120)
  await page.mouse.down()
  await page.mouse.move(filterHandleBox.x + 65, filterHandleBox.y + 120, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(before => document.querySelector('.catalog-filter-column')?.getBoundingClientRect().width > before + 40, filterBeforeWidth)
  await filterHandle.focus()
  const filterDraggedWidth = Number(await filterHandle.getAttribute('aria-valuenow'))
  await filterHandle.press('ArrowRight')
  assert.equal(Number(await filterHandle.getAttribute('aria-valuenow')), filterDraggedWidth + 16)
  await filterHandle.press('ArrowLeft')
  assert.equal(Number(await filterHandle.getAttribute('aria-valuenow')), filterDraggedWidth)

  // 窗口失焦必须释放捕获并恢复页面选择，后续移动不能继续改宽。
  const blurHandleBox = await filterHandle.boundingBox()
  await page.mouse.move(blurHandleBox.x + 5, blurHandleBox.y + 120)
  await page.mouse.down()
  await page.mouse.move(blurHandleBox.x + 29, blurHandleBox.y + 120, { steps: 3 })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForFunction(() => !document.querySelector('[data-testid="catalog-filter-resize-handle"]')?.classList.contains('is-resizing'))
  assert.equal(await page.evaluate(() => document.body.style.userSelect), '')
  assert.equal(await page.evaluate(() => document.body.style.cursor), '')
  const blurredWidth = (await filterColumn.boundingBox()).width
  await page.mouse.move(blurHandleBox.x + 89, blurHandleBox.y + 120, { steps: 3 })
  await page.waitForTimeout(50)
  assert.ok(Math.abs((await filterColumn.boundingBox()).width - blurredWidth) < 2, '失焦后 pointermove 不再调整宽度')
  await page.mouse.up()

  const rail = page.locator('.catalog-collections')
  const beforeWidth = (await rail.boundingBox()).width
  const widthHandle = page.getByTestId('combo-panel-resize-handle')
  const handle = await widthHandle.boundingBox()
  await page.mouse.move(handle.x + 5, handle.y + 120)
  await page.mouse.down()
  await page.mouse.move(handle.x - 97, handle.y + 120, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(before => document.querySelector('.catalog-collections')?.getBoundingClientRect().width > before + 50, beforeWidth)
  const afterWidth = (await rail.boundingBox()).width
  assert.ok(afterWidth > beforeWidth + 50, `拖宽应联动外层布局（${beforeWidth}→${afterWidth}）`)
  await widthHandle.focus()
  await widthHandle.press('ArrowLeft')
  assert.equal(Number(await widthHandle.getAttribute('aria-valuenow')), Math.round(afterWidth) + 16)
  await widthHandle.press('ArrowRight')
  assert.equal(Number(await widthHandle.getAttribute('aria-valuenow')), Math.round(afterWidth))

  const filterGroupsResetButton = filterColumn.getByRole('button', { name: '全部清除', exact: true })
  // 平铺分组筛选常驻左栏（本 mock 高级 groups 为空时不渲染高级组），保留最小宽度与组合栏拖宽。
  assert.equal(await page.getByRole('button', { name: '全部筛选', exact: true }).count(), 0, '不再提供全部筛选抽屉按钮')
  await filterGroupsResetButton.waitFor()
  await page.getByText('等级、空间、品类、材质、功能等筛选仅作用于公共库').waitFor()
  assert.ok(Math.abs((await rail.boundingBox()).width - afterWidth) < 2, '平铺筛选保留组合栏拖宽')
  const filterHandleAfter = page.getByTestId('catalog-filter-resize-handle')
  assert.equal(await filterHandleAfter.getAttribute('aria-valuemin'), '180', '左栏最小宽度固定 180')
  await filterHandleAfter.focus()
  await filterHandleAfter.press('Home')
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="catalog-filter-resize-handle"]')?.getAttribute('aria-valuenow')) === 180)
  assert.ok(Math.abs((await filterColumn.boundingBox()).width - 180) < 2, '左栏 Home 收拢到最小宽度 180px')
  assert.ok(Math.abs((await rail.boundingBox()).width - afterWidth) < 2, '左栏最小宽度调整不改变收藏栏拖宽')

  // 高度分隔条：键盘可达双方 120px 下限，方向键步进仍受边界约束。
  const separator = page.getByRole('separator', { name: '调整组合与收藏夹高度', exact: true })
  await separator.focus()
  await separator.press('Home')
  assert.equal(await separator.getAttribute('aria-valuenow'), '120')
  assert.ok(Math.abs((await panel.boundingBox()).height - 120) < 2, 'Home 将组合面板收紧到最小高度')
  await separator.press('End')
  const favorites = page.locator('.catalog-favorites-panel')
  assert.ok(Math.abs((await favorites.boundingBox()).height - 120) < 2, 'End 保留收藏面板最小高度')
  const maxHeight = Number(await separator.getAttribute('aria-valuenow'))
  await separator.press('ArrowUp')
  assert.equal(Number(await separator.getAttribute('aria-valuenow')), maxHeight - 16)

  // 窄屏改为自然文档流，不显示高度或宽度拖拽手柄。
  await page.setViewportSize({ width: 768, height: 1024 })
  assert.equal(await separator.isVisible(), false)
  assert.equal(await page.getByTestId('combo-panel-resize-handle').isVisible(), false)
  assert.equal(await page.getByTestId('catalog-filter-resize-handle').isVisible(), false)
  assert.equal(await page.locator('.catalog-main').evaluate(element => element.getBoundingClientRect().width > 0), true)
  await page.setViewportSize({ width: 1600, height: 1000 })

  // 删除需确认，副本保留，原组合的收藏同步消失。
  await reloadedCard.getByRole('button', { name: '删除组合', exact: true }).click()
  const deleteDialog = page.getByRole('dialog', { name: '删除组合' })
  await deleteDialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await page.locator(`[data-bundle-id="${originalId}"]`).waitFor({ state: 'detached' })
  assert.deepEqual(state.deleted.length, 1)
  assert.equal(await panel.getByTestId('combo-card').count(), 1)
  assert.equal(await page.getByTestId('favorite-bundle').count(), 0)

  assert.deepEqual(errors, [], '页面不能有未捕获异常')
  await context.close()

  // 组内含失效商品：标注已失效，仍可添加其他商品，也可移除失效条目
  const invalid = await openPage([{
    bundleId: 'CB-1', name: '含失效商品组合', revision: 1,
    items: [{ rspuId: 'P-GONE', variantId: 'V1', quantity: 1, name: '保留名称的旧商品', variant: '旧规格' }],
  }])
  const invCard = invalid.page.getByTestId('combo-card').first()
  await invCard.waitFor({ state: 'visible' })
  assert.match(await invCard.innerText(), /已失效/)
  assert.match(await invCard.locator('.combo-thumb').getAttribute('title'), /保留名称的旧商品/)
  assert.equal(await invCard.getByRole('link').count(), 0, '有名称的失效条目也不能当正常商品链接')
  await invCard.getByRole('button', { name: '添加商品', exact: true }).first().click()
  const invPicker = invalid.page.getByRole('dialog', { name: '选择商品' })
  await invPicker.getByRole('checkbox', { name: products.P1.productName, exact: true }).check()
  await invPicker.getByRole('button', { name: '确认加入', exact: true }).click()
  await invPicker.waitFor({ state: 'hidden' })
  assert.match(await invCard.innerText(), /2\/5/)
  assert.match(await invCard.innerText(), /已失效/, '保存其他商品后仍保留失效标记')
  await invalid.page.reload({ waitUntil: 'networkidle' })
  await invCard.waitFor()
  assert.match(await invCard.innerText(), /已失效/, '刷新后重新核验失效状态')
  await invCard.getByRole('button', { name: '移除保留名称的旧商品', exact: true }).click()
  await invalid.page.waitForFunction(() => document.querySelector('[data-testid="combo-card"]')?.textContent?.includes('1/5'))
  assert.deepEqual(invalid.state.saves.at(-1).items.map(item => item.rspuId), ['P1'])
  assert.deepEqual(invalid.errors, [])
  await invalid.context.close()

  // 第一次保存未结束时再次保存：按组合排队，两件都保留且 revision 连续
  const queued = await openPage([{
    bundleId: 'CB-1', name: '排队组合', revision: 1,
    items: [{ rspuId: 'P1', variantId: 'V1', quantity: 1 }, { rspuId: 'P2', variantId: 'V1', quantity: 1 }, { rspuId: 'P3', variantId: 'V1', quantity: 1 }],
  }])
  const queuedCard = queued.page.getByTestId('combo-card').first()
  await queuedCard.waitFor({ state: 'visible' })
  queued.state.saveDelays = [400, 0]
  await queued.page.getByTestId('product-card-P4').dragTo(queuedCard)
  await queued.page.getByTestId('product-card-P5').dragTo(queuedCard)
  await queued.page.waitForFunction(() => document.querySelector('[data-testid="combo-card"]')?.textContent?.includes('5/5'))
  assert.deepEqual(queued.state.saves.map(save => save.revision), [2, 3], '第二次保存排在第一次之后，revision 不冲突')
  assert.deepEqual(queued.state.saves.at(-1).items.map(item => item.rspuId), ['P1', 'P2', 'P3', 'P4', 'P5'])
  assert.deepEqual(queued.errors, [])
  await queued.context.close()

  // 换号立即清空旧组合，A 的慢保存响应也不得写回 B 的列表。
  const switched = await openPage([{
    bundleId: 'CB-A', name: '账号A组合', revision: 1,
    items: [{ rspuId: 'P1', variantId: 'V1', quantity: 1 }],
  }])
  const switchedCard = switched.page.locator('[data-bundle-id="CB-A"]')
  await switchedCard.waitFor({ state: 'visible' })
  await switchedCard.locator('.combo-name').dblclick()
  const switchedNameDialog = switched.page.getByRole('dialog', { name: '命名组合' })
  await switchedNameDialog.getByRole('textbox', { name: '组合名称' }).fill('账号A慢保存')
  switched.state.saveDelays = [400]
  await switchedNameDialog.getByRole('button', { name: '确认', exact: true }).click()
  const accountB = { ...dealerUser, userId: 'DEALER-2', displayName: '开发账号B' }
  switched.state.activeUser = accountB
  switched.state.combos = [{ bundleId: 'CB-B', name: '账号B组合', revision: 1, items: [], personalFavorite: false, projectFavoriteIds: [] }]
  await switched.page.evaluate(async user => {
    const { useAuth } = await import('/_nuxt/composables/useAuth.ts')
    window.useNuxtApp().runWithContext(() => useAuth().updateSession(user, true))
  }, accountB)
  await switched.page.locator('[data-bundle-id="CB-B"]').waitFor({ state: 'visible' })
  await switchedNameDialog.waitFor({ state: 'hidden' })
  await switched.page.waitForTimeout(500)
  assert.equal(await switched.page.locator('[data-bundle-id="CB-A"]').count(), 0, 'A 的慢保存不得写回 B 的组合列表')
  assert.match(await switched.page.getByTestId('combo-panel').innerText(), /账号B组合/)
  assert.doesNotMatch(await switched.page.getByTestId('combo-panel').innerText(), /账号A慢保存/)
  assert.deepEqual(switched.errors, [])
  await switched.context.close()

  const favoriteSession = await openPage([{
    bundleId: 'CB-FAVORITE-A', name: '账号A收藏组合', revision: 1, personalFavorite: true,
    items: [{ rspuId: 'P1', variantId: 'V1', quantity: 1 }],
  }])
  const favoriteA = favoriteSession.page.getByTestId('favorite-bundle')
  await favoriteA.waitFor({ state: 'visible' })
  await favoriteSession.page.getByRole('button', { name: '编辑收藏账号A收藏组合', exact: true }).first().click()
  const favoriteADialog = favoriteSession.page.getByRole('dialog', { name: '收藏组合' })
  await favoriteADialog.waitFor({ state: 'visible' })
  favoriteSession.state.activeUser = accountB
  favoriteSession.state.combos = []
  await favoriteSession.page.evaluate(async user => {
    const { useAuth } = await import('/_nuxt/composables/useAuth.ts')
    window.useNuxtApp().runWithContext(() => useAuth().updateSession(user, true))
  }, accountB)
  await favoriteADialog.waitFor({ state: 'hidden' })
  await favoriteA.waitFor({ state: 'detached' })
  assert.equal(await favoriteSession.page.getByTestId('favorite-bundle').count(), 0, '换号后不得保留 A 的收藏条目')
  assert.deepEqual(favoriteSession.errors, [])
  await favoriteSession.context.close()

  const partial = await openPage([
    { bundleId: 'CB-REMOVED', name: '可取消组合', revision: 1, personalFavorite: true, items: [] },
    { bundleId: 'CB-UNCHANGED', name: '保留收藏组合', revision: 1, personalFavorite: true, items: [] },
  ])
  partial.state.rejectUnfavorite = 'CB-UNCHANGED'
  const entries = partial.page.getByTestId('favorite-bundle')
  await entries.filter({ hasText: '可取消组合' }).waitFor()
  await partial.page.getByTestId('favorite-batch-toggle').click()
  await partial.page.getByRole('button', { name: '选择可取消组合', exact: true }).click()
  await partial.page.getByRole('button', { name: '选择保留收藏组合', exact: true }).click()
  await partial.page.getByTestId('favorite-batch-remove').click()
  const partialDialog = partial.page.getByRole('dialog', { name: '批量取消收藏' })
  await partialDialog.getByTestId('favorite-remove-confirm').click()
  await partialDialog.getByText(/模拟取消收藏失败/).waitFor()
  await entries.filter({ hasText: '可取消组合' }).waitFor({ state: 'detached' })
  await partialDialog.getByRole('button', { name: '取消', exact: true }).click()
  await entries.filter({ hasText: '保留收藏组合' }).waitFor({ state: 'visible' })
  await partial.page.locator('[data-bundle-id="CB-REMOVED"]').getByRole('button', { name: '加入个人收藏', exact: true }).waitFor()
  assert.deepEqual(partial.errors, [])
  await partial.context.close()

  // 每账号最多 10 个组合：达到上限后创建入口禁用
  const full = await openPage(Array.from({ length: 10 }, (_, index) => ({
    bundleId: `CB-${index + 1}`, name: `组合${index + 1}`, revision: 1, items: [],
  })))
  const fullPanel = full.page.getByTestId('combo-panel')
  await fullPanel.getByTestId('combo-card').first().waitFor({ state: 'visible' })
  assert.equal(await fullPanel.getByTestId('combo-card').count(), 10)
  assert.equal(await fullPanel.getByRole('button', { name: '创建新的组合' }).isDisabled(), true)
  assert.deepEqual(full.errors, [])
  await full.context.close()

  console.log('E2E product combos passed')
} finally {
  await browser.close()
}
