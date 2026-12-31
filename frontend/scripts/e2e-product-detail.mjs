import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({
  headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
})
const product = {
  rspuId: 'DETAIL', productName: '分级办公桌', retailPrice: 1300,
  productLevel: 'A,B', status: 'active', images: [],
  variants: [
    { variantId: 'VA', displayName: '胡桃桌', sizeText: '1200 × 600', productLevel: 'A', retailPrice: 1300, status: 'active' },
    { variantId: 'VB', displayName: '橡木桌', sizeText: '1400 × 700', productLevel: 'B', retailPrice: 1900, status: 'active' },
    { variantId: 'VP', displayName: '定制桌', sizeText: '1600 × 800', productLevel: 'B', retailPrice: null, status: 'active' },
  ],
}
const local = {
  product: { id: 'LOCAL', name: '本地柜', factoryModel: '柜-01', productLevel: 'A,B' },
  variants: [
    { id: 'V-LOCAL-1', name: '窄柜', widthMm: 800, referencePrice: 800 },
    { id: 'V-LOCAL-2', name: '宽柜', widthMm: 1000, referencePrice: 1000 },
  ],
  images: [], canWrite: false,
}
const bundlesPath = '/api/v1/office/product-bundles'
const bundles = []
const bundleWrites = []
const folderWrites = []
const folders = new Set(['OLD-FOLDER'])
let favoriteReads = 0
let failFavoriteRead
const waitForRead = new Promise(resolve => { failFavoriteRead = resolve })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  await page.route('**/api/**', async route => {
    const { pathname } = new URL(route.request().url())
    const method = route.request().method()
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (pathname === '/api/auth/me') return respond({
      userId: 'DEALER', username: 'dealer', displayName: '测试经销商', role: 'DEALER', workspaceType: 'DEALER',
    })
    if (pathname === '/api/v1/products/DETAIL') return respond(product)
    if (pathname === '/api/v1/office/local-products/LOCAL') return respond(local)
    if (pathname === '/api/v1/office/favorites/product-ids') {
      if (++favoriteReads === 1) {
        await waitForRead
        return route.fulfill({ json: { code: 503, message: '暂时无法读取收藏' } })
      }
      // 模拟读取状态后，另一页面已收藏。快捷添加仍须保留旧分组。
      return respond([])
    }
    if (pathname === '/api/v1/office/favorites/folders') return respond([
      { folderId: 'NEW-FOLDER', name: '新分组', itemCount: 0 },
    ])
    if (pathname === '/api/v1/office/favorites/products/DETAIL' && method === 'PUT') {
      const body = route.request().postDataJSON()
      folderWrites.push(body)
      if (!body.append) folders.clear()
      for (const id of body.folderIds) folders.add(id)
      return respond(null)
    }
    if (pathname === bundlesPath && method === 'GET') return respond(bundles)
    if (pathname.startsWith(`${bundlesPath}/`) && method === 'PUT') {
      const bundleId = pathname.slice(bundlesPath.length + 1)
      const body = route.request().postDataJSON()
      bundleWrites.push(body)
      const row = {
        ...body, bundleId, revision: body.revision + 1, personalFavorite: false, projectFavoriteIds: [],
        items: body.items.map(item => ({ ...item, available: true })),
      }
      const index = bundles.findIndex(bundle => bundle.bundleId === bundleId)
      if (index === -1) bundles.unshift(row)
      else bundles[index] = row
      return respond(row)
    }
    return respond([])
  })

  const favorite = page.getByTestId('detail-personal-favorite-btn')
  const comboButton = page.getByTestId('detail-create-combo-btn')
  const combo = page.getByTestId('detail-combo-popover')
  const newCombo = page.getByTestId('detail-new-combo-trigger')
  const dimensions = page.getByTestId('catalog-product-dimensions')
  const specifications = page.getByRole('region', { name: '规格与报价' })
  const summary = specifications.getByText('含税合计：').locator('..')

  async function createBundle() {
    await comboButton.click()
    await newCombo.click()
    await combo.getByRole('button', { name: '创建并加入' }).click()
    await combo.waitFor({ state: 'hidden' })
  }

  await page.goto(`${baseUrl}/products/DETAIL`)
  await page.getByRole('heading', { name: product.productName }).waitFor()
  await favorite.getByText('读取收藏中…').waitFor()
  assert.equal(await favorite.isDisabled(), true)
  assert.equal(await page.getByTestId('personal-group-picker').count(), 0)
  failFavoriteRead()
  await favorite.getByText('重试读取收藏').waitFor()
  await favorite.click()
  await favorite.getByText('个人收藏', { exact: true }).waitFor()
  await favorite.click()
  await page.getByTestId('personal-group-option').click()
  await favorite.getByText('已个人收藏').waitFor()
  assert.deepEqual(folderWrites, [{ folderIds: ['NEW-FOLDER'], append: true }])
  assert.deepEqual([...folders], ['OLD-FOLDER', 'NEW-FOLDER'])

  const gradeB = page.getByTestId('product-grade-switcher').getByRole('button', { name: 'B级' })
  await gradeB.click()
  assert.equal(await gradeB.getAttribute('aria-pressed'), 'true')
  assert.equal(await dimensions.innerText(), '1400 × 700')
  await page.getByRole('region', { name: '商品资料' }).getByText('¥ 1,900.00', { exact: true }).waitFor()
  await createBundle()
  assert.equal(bundleWrites.at(-1).items[0].variantId, 'VB')

  const oakRadio = specifications.getByRole('radio', { name: '选用 橡木桌' })
  const customRadio = specifications.getByRole('radio', { name: '选用 定制桌' })
  await oakRadio.focus()
  await oakRadio.press('ArrowDown')
  assert.equal(await customRadio.isChecked(), true)
  assert.equal(await dimensions.innerText(), '1600 × 800')
  await specifications.getByRole('checkbox', { name: '勾选 胡桃桌' }).press('Space')
  await summary.getByText('¥ 1,300', { exact: true }).waitFor()
  await specifications.getByRole('checkbox', { name: '勾选 定制桌' }).press('Space')
  await summary.getByText('待核', { exact: true }).waitFor()
  assert.equal(await customRadio.isChecked(), true, '勾选报价不改变选用规格')
  assert.equal(await page.getByLabel('评分 4.5 星').count(), 0)
  await page.getByTestId('catalog-reviews-section').getByText('暂无评价').waitFor()

  await page.goto(`${baseUrl}/products/local/LOCAL`)
  await page.getByText('商品等级：A级 / B级', { exact: true }).waitFor()
  assert.equal(await page.getByTestId('product-grade-switcher').count(), 0)
  await comboButton.click()
  await combo.getByRole('button', { name: /分级办公桌组合/ }).click()
  await combo.waitFor({ state: 'hidden' })
  assert.deepEqual(bundleWrites.at(-1).items.at(-1), { rspuId: 'OFFICE-LOCAL-LOCAL', variantId: 'V-LOCAL-1', quantity: 1 })
  await page.getByRole('radio', { name: '选用 宽柜' }).check()
  await createBundle()
  assert.deepEqual(bundleWrites.at(-1).items[0], { rspuId: 'OFFICE-LOCAL-LOCAL', variantId: 'V-LOCAL-2', quantity: 1 })

  for (let i = bundles.length; i < 10; i++) {
    bundles.push({ bundleId: `FULL-${i}`, name: `组合 ${i}`, revision: 1, items: [] })
  }
  await comboButton.click()
  await combo.getByText('最多创建10个组合').waitFor()
  assert.equal(await newCombo.isDisabled(), true)
  assert.equal(await combo.getByRole('button', { name: /分级办公桌组合/ }).isEnabled(), true)
  assert.equal(bundleWrites.length, 3)
  console.log('商品详情模拟回归通过：收藏加载与追加、公共和本地规格、报价勾选与键盘选择、组合上限、评价空状态。')
} finally {
  failFavoriteRead()
  await browser.close()
}
