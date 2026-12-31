import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createReviewConfirmMock, fulfillReviewConfirm, confirmAllReviews } from './helpers/review-confirm-mock.mjs'
import { reviewFloorAnalysis } from './helpers/review-floor-mock.mjs'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true })
const page = await context.newPage()
// 仅让开发模式警告徽标不拦截指针，不隐藏页面脚本错误。
await page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    style.textContent = 'nuxt-error-overlay-badge { pointer-events: none !important; }'
    document.head.appendChild(style)
  })
})
const pageErrors = []
page.on('pageerror', error => pageErrors.push(error.message))

async function openImportRecords() {
  await page.evaluate(async () => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push('/products/import-records')
  })
  await page.waitForURL(url => url.pathname === '/products/import-records')
}
let retiredProjectImageRequests = 0
page.on('request', request => {
  if (new URL(request.url()).pathname === '/uploads/images/retired-project-reference.png') retiredProjectImageRequests++
})
let listMode = 'success'
let catalogEnabled = true
let catalogDealer = true
let includeLocalFixture = false
let rejectCatalogChange = false
const catalogUpdates = []
const localProduct = { id: 'LOCAL-TEA-TABLE', revision: 1, name: '本地样品茶几', categoryCode: 'CODE-1', factoryModel: 'LOCAL-001', factoryCode: 'FC-LOCAL' }
let localReferencePrice = 1380.5
let localFactoryPrice = 800
const localCatalogRow = () => ({ ...localProduct, primaryImageId: localImageId, minReferencePrice: localReferencePrice, multipleVariants: true })
const localImageId = 'LOCAL-IMAGE'
const localSideImageId = 'LOCAL-SIDE-IMAGE'
const localCollectionId = 'OFFICE-LOCAL-' + localProduct.id
const localFavoriteProduct = {
  rspuId: localCollectionId, rspuCode: localProduct.factoryModel, productName: localProduct.name,
  status: 'active', primaryImageUrl: '/api/v1/office/local-products/images/' + localImageId,
}
const savedBundles = []
let staffCanEditLocalProducts = false
let localCapacityUsed = 4999
let supplierCapacityPreview = false
let existingPreviewModels = []
let lateDuplicateModel = null
const materialSuggestionRequests = []
let failMaterialSuggestion = false
let materialBatchPreview = false
let variantMaterialPreview = false
let batchMaterialFailuresRemaining = 1
let materialBatchResponseGate = null
let releaseMaterialBatchResponses = null
const classificationEvents = []
const capacitySaves = []
const quotaPreviewProducts = ['LIMIT-1', 'LIMIT-2'].map(factoryModel => ({
  name: '额度验证 ' + factoryModel, categoryCode: 'CODE-1', factoryModel, images: [],
  variants: [{ name: '默认规格', widthMm: 1200, depthMm: 600, heightMm: 450, referencePrice: 1380.5 }],
}))
const batchMaterialProducts = Array.from({ length: 12 }, (_, index) => ({
  ...quotaPreviewProducts[0], categoryCode: '', name: `批量材质商品 ${index + 1}`, factoryModel: `BULK-${index + 1}`,
  variants: [{ name: '标准', widthMm: 1200, depthMm: 600, heightMm: 750, material: [0, 6].includes(index) ? '钢板' : '' }],
}))
let catalogPageRequests = 0
let localListRequests = 0
const localListQueries = []
let localListHasMore = false
let failLocalList = false
let localListDenial
let localSessionCheck
let delaySuggestions = false
let importRequests = 0
let legacyAuditDetailRequests = 0
const favoriteFolders = []
const favoriteItems = []
const favoriteSaveRequests = []
const favoriteTags = new Map()
const projectFavoriteItems = []
const projectFavoriteSaveRequests = []
let failNextProjectFavoriteSave = false
let failNextFavoriteSave = false
let failNextFavoriteFolders = false
let delayNextFavoriteSave = false
let delayedFavoriteRspuId = null
let delayNextFavoriteCreate = false
let delayNextFavoriteIds = false
let delayNextProjectFavoriteIds = false
let delayNextProjectFavoriteRead = false
let personalFavoriteIdsRequests = 0
function ensureDefaultFavoriteFolder() {
  if (!favoriteFolders.some(folder => folder.defaultFolder)) {
    favoriteFolders.push({ folderId: 'F-DEFAULT', name: '默认收藏夹', defaultFolder: true })
  }
}
function favoriteFolderData(rspuId) {
  ensureDefaultFavoriteFolder()
  return favoriteFolders.map(folder => ({
    ...folder,
    itemCount: favoriteItems.filter(item => item.folderId === folder.folderId).length,
    selected: !!rspuId && favoriteItems.some(item => item.folderId === folder.folderId && item.rspuId === rspuId),
  }))
}
const products = Array.from({ length: 23 }, (_, index) => ({
  rspuId: `PRODUCT-${index + 1}`,
  rspuCode: `RSDP-${String(index + 1).padStart(3, '0')}`,
  externalCode: `EXTERNAL-${index + 1}`,
  productName: index % 2 ? `简约办公桌 ${index + 1}` : `人体工学椅 ${index + 1}`,
  categoryPath: index < 4 ? ['办公家具', index % 2 ? '办公桌' : '办公椅'] : undefined,
  colorPrimaryName: index === 2 ? '深木色' : index < 4 ? '胡桃色' : null,
  positioningLabel: '现代办公', primaryImageUrl: null, retailPrice: 980 + index * 100,
  referencePriceBand: '标准', productLevel: 'B', warrantyYears: 3,
  sixDimTags: '{"A":["A1"],"B":["B2"]}', status: index < 20 ? 'active' : 'inactive',
}))
const batchOverview = {
  batchId: 'BATCH-MOCK', fileName: '商品清单.xlsx', status: 'done',
  totalRows: 2, successCount: 1, failedCount: 1,
}
const localImport = {
  id: '00000000-0000-4000-8000-000000000001', fileName: '本地商品导入.xlsx',
  fileBytes: 3 * 1024 * 1024, actorName: '测试用户', createdAt: '2026-11-25T06:00:00Z',
  batchCount: 2, productCount: 1,
}
let historicalImportRequests = 0
let currentRole = 'USER'
let currentUserId = 'MOCK-USER'
let refreshedLocalName = ''
await context.route('**/api/auth/me', async route => {
  if (localSessionCheck) {
    const check = localSessionCheck
    localSessionCheck = undefined
    await check
    return route.fulfill({ status: 503, json: { code: 503, message: '暂时无法确认登录状态' } })
  }
  return route.fulfill({ json: { code: 200, data: { userId: currentUserId, username: 'test', displayName: '测试用户', role: currentRole } } })
})
const reviewMock = createReviewConfirmMock()
let canvasState = null
let canvasVersion = 0
const defaultProject = {
  projectId: 'OFFICE-PROJECT-001', name: '默认办公项目', customerRequirements: '', requirementsRevision: 1,
  budgetTotal: 124331.15, budgetStatus: 'PENDING_PRICING',
  leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] }, collaborators: [],
  referenceImages: [{ url: '/uploads/images/retired-project-reference.png', name: '历史项目图片' }],
  floors: [{ projectId: 'OFFICE-PROJECT-001', floorId: 'OFFICE-PROJECT-001', name: '默认楼层', sortOrder: 1 }],
}
const secondProject = {
  projectId: 'OFFICE-PROJECT-002', name: '第二个办公项目', customerRequirements: '', requirementsRevision: 1,
  leader: { userId: 'MOCK-USER', username: 'test', displayName: '测试用户', role: 'LEADER', permissions: ['READ', 'EDIT', 'EXPORT_PROJECT'] }, collaborators: [],
  floors: [{ projectId: 'OFFICE-PROJECT-002', floorId: 'OFFICE-PROJECT-002-FLOOR', name: '默认楼层', sortOrder: 1 }],
}
const availableProjects = [defaultProject, secondProject]
await context.route('**/api/v1/**', async route => {
  if (fulfillReviewConfirm(reviewMock, route)) return
  const request = route.request()
  const url = new URL(request.url())
  const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ code: status, message: status === 200 ? '成功' : '服务暂不可用', data }) })
  if (url.pathname === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
  if (/^\/api\/v1\/office\/projects\/[^/]+\/reference-image$/.test(url.pathname) && request.method() === 'GET') {
    return route.fulfill({ status: 404, body: '' })
  }
  const decisionCard = '/api/v1/office/projects/OFFICE-PROJECT-001/requirements/decision-card'
  if (url.pathname === `${decisionCard}/extract` && request.method() === 'POST') {
    return respond({ sourceRevision: defaultProject.requirementsRevision, answers: {} })
  }
  if (url.pathname === `${decisionCard}/answers` && request.method() === 'PUT') {
    assert.equal(request.postDataJSON().requirementsRevision, defaultProject.requirementsRevision)
    defaultProject.requirementsRevision++
    return respond({
      requirementsRevision: defaultProject.requirementsRevision,
      customerRequirements: defaultProject.customerRequirements,
    })
  }
  const adminCatalog = '/api/v1/office/admin/local-products'
  if (url.pathname === '/api/v1/office/admin/workspaces') return respond([
    { workspaceId: 'WS-A', name: '甲工作区' }, { workspaceId: 'WS-B', name: '乙工作区' },
  ])
  if (url.pathname.startsWith(adminCatalog)) {
    if (currentRole !== 'ADMIN') return respond(null, 403)
    const workspace = url.searchParams.get('workspaceId')
    if (url.pathname === adminCatalog) return respond({ products: workspace === 'WS-A' ? [localCatalogRow()] : [], hasMore: false })
    if (url.pathname === `${adminCatalog}/imports`) return respond({ records: workspace === 'WS-A' ? [localImport] : [], hasMore: false })
    if (workspace !== 'WS-A') return respond(null, 404)
    if (url.pathname === `${adminCatalog}/imports/${localImport.id}`) return respond({
      record: localImport, products: [localProduct], deliveries: [{ batchId: 'batch-1', state: 'DELIVERED', reviewId: 'review-1' }],
    })
    if (url.pathname === `${adminCatalog}/${localProduct.id}`) return respond({
      product: localProduct, variants: [{ id: 'STANDARD', name: '默认规格', widthMm: 1200, depthMm: 600, heightMm: 450 }],
      images: [{ id: localImageId, mediaType: 'image/png' }], canWrite: false,
    })
    if (url.pathname === `${adminCatalog}/images/${localImageId}`) return route.fulfill({ contentType: 'image/png', body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9GQAAAAASUVORK5CYII=', 'base64') })
  }
  if (url.pathname === '/api/v1/office/projects' && request.method() === 'GET') return respond(availableProjects)
  if (url.pathname === '/api/v1/floor-plan/analyze' && request.method() === 'POST') {
    return respond({ analysisId: reviewFloorAnalysis.analysisId })
  }
  if (url.pathname === `/api/v1/floor-plan/${reviewFloorAnalysis.analysisId}`) return respond(reviewFloorAnalysis)
  if (url.pathname === '/api/v1/office/projects/OFFICE-PROJECT-001/requirements' && request.method() === 'PATCH') {
    defaultProject.customerRequirements = request.postDataJSON().customerRequirements
    defaultProject.requirementsRevision++
    const { budgetStatus, budgetTotal, ...details } = defaultProject
    return respond(details)
  }
  if (url.pathname === '/api/v1/products/capabilities') return respond({ managed: true })
  if (url.pathname === '/api/v1/office/product-bundles' && request.method() === 'GET') return respond(savedBundles)
  if (/^\/api\/v1\/office\/product-bundles\/[^/]+$/.test(url.pathname) && request.method() === 'PUT') {
    const { name, revision, items } = request.postDataJSON()
    const bundle = { bundleId: url.pathname.split('/').at(-1), name, revision: revision + 1,
      items: items.map(item => ({ ...item, name: localProduct.name, variant: '加长规格' })) }
    const bundleIndex = savedBundles.findIndex(row => row.bundleId === bundle.bundleId)
    if (bundleIndex >= 0) savedBundles[bundleIndex] = bundle
    else savedBundles.push(bundle)
    return respond(bundle)
  }
  // 组合选品弹窗的商品列表走 /products/page；这里提供本地茶几供手动选规格验证。
  if (url.pathname === '/api/v1/products/page' && request.method() === 'GET') {
    const rows = [{ rspuId: localCollectionId, rspuCode: localProduct.factoryModel, externalCode: null,
      productName: localProduct.name, categoryPath: [localProduct.categoryCode], colorPrimaryName: null,
      primaryImageUrl: null, retailPrice: localReferencePrice, status: 'active' }]
    return respond({ rows, total: rows.length, catalogTotal: rows.length, localTotal: 1,
      canManageLocal: false, sharedUnavailable: false })
  }
  if (url.pathname === '/api/v1/office/local-products/capacity') return respond({ used: localCapacityUsed, limit: 5000 })
  if (url.pathname === '/api/v1/office/local-products/excel-category-suggestions') {
    classificationEvents.push('category')
    return respond(Object.fromEntries(request.postDataJSON().products.map((_, index) => [index, 'CODE-1'])))
  }
  if (url.pathname === '/api/v1/office/local-products/excel-product-material-suggestion') {
    const product = request.postDataJSON()
    materialSuggestionRequests.push(product)
    if (materialBatchPreview) {
      classificationEvents.push('material')
      if (materialBatchResponseGate) await materialBatchResponseGate
    }
    if (variantMaterialPreview) return respond({ material: product.variantName === '网布款' ? '网布' : 'PU合成革', basis: 'SOURCE_TEXT', reason: '当前规格原文', requiresReview: false })
    if (failMaterialSuggestion) return respond(null, 503)
    if (materialBatchPreview && product.factoryModel === 'BULK-2' && batchMaterialFailuresRemaining-- > 0) return respond(null, 503)
    if (materialBatchPreview && product.factoryModel === 'BULK-3') return respond({ material: '', basis: 'UNKNOWN', reason: '没有可靠的原表说明或图片依据。' })
    if (materialBatchPreview && product.factoryModel === 'BULK-5') return respond({ material: '金属', basis: 'IMAGE_ESTIMATE', reason: '只能确认支架，台面无法确认。', requiresReview: true })
    if (materialBatchPreview && product.factoryModel === 'BULK-8') return respond({ material: '玻璃、金属', basis: 'IMAGE_ESTIMATE', reason: '当前商品可见玻璃台面和金属支架。', requiresReview: false })
    return respond({ material: '中密度纤维板、钢板', basis: 'SOURCE_TEXT', reason: '当前规格原文为MDF台面、钢板支架。', requiresReview: false })
  }
  if (url.pathname === '/api/v1/office/local-products/excel-preview') {
    if (variantMaterialPreview) return respond({ products: [], errors: [], previewId: 'VARIANT-PREVIEW', imageSizes: {}, supplier: {
      products: ['WITH-ROW-IMAGES', 'WITHOUT-ROW-IMAGES'].map(factoryModel => ({
        product: { ...quotaPreviewProducts[0], factoryModel, variants: ['网布款', '皮款'].map((name, index) => ({
          name, widthMm: 600 + index * 100, depthMm: 600, heightMm: 900, color: index ? '棕色' : '黑色', material: '',
        })) },
        sources: [], images: [{ key: 'row-a', selected: true }, { key: 'row-b', selected: true }],
        variantEvidence: ['网布款：网布', '皮款：PU皮'].map((description, index) => ({ description,
          imageKeys: factoryModel === 'WITH-ROW-IMAGES' ? [index ? 'row-b' : 'row-a'] : [],
          specificationCell: { sheet: '规格表', row: index + 2, column: 'B' },
        })),
      })), images: { 'row-a': { id: 'ROW-A', mediaType: 'image/png' }, 'row-b': { id: 'ROW-B', mediaType: 'image/png' } },
    } })
    if (supplierCapacityPreview) return respond({
      products: [], errors: [], previewId: 'SUPPLIER-QUOTA-PREVIEW', imageSizes: {}, existingModels: existingPreviewModels,
      mappingSheets: [{ index: 0, name: '报价册', headers: [{ row: 1, columns: [
        { index: 0, label: '型号' }, { index: 1, label: '品名' }, { index: 2, label: '单价' },
      ] }] }],
      supplier: { products: (materialBatchPreview ? batchMaterialProducts : quotaPreviewProducts).map(product => ({
        product: { ...product, variants: product.variants.map(variant => ({ ...variant, referencePrice: null })) },
        sources: [], images: [],
        variantEvidence: product.variants.map(() => ({ description: materialBatchPreview && product.factoryModel === 'BULK-7' ? 'MDF台面、钢板支架' : '',
          materialSource: materialBatchPreview && product.factoryModel === 'BULK-7' ? 'DESCRIPTION' : product.factoryModel === 'BULK-1' ? 'COLUMN' : null })),
      })), images: {} },
    })
    return respond({ products: quotaPreviewProducts, errors: [], previewId: 'QUOTA-PREVIEW', imageSizes: {}, existingModels: existingPreviewModels })
  }
  if (url.pathname === '/api/v1/office/local-products/imports') {
    const query = url.searchParams.get('search') || ''
    return respond({ canWrite: catalogDealer || staffCanEditLocalProducts, hasMore: false,
      records: localImport.fileName.includes(query) ? [localImport] : [] })
  }
  if (url.pathname === `/api/v1/office/local-products/imports/${localImport.id}`) {
    return respond({ record: localImport, products: [{ id: localProduct.id, name: localProduct.name, revision: 1 }] })
  }
  if (url.pathname === '/api/v1/office/local-products') {
    if (request.method() === 'POST') {
      const { products, skipExisting } = request.postDataJSON()
      if (products[0]?.id === localProduct.id) {
        const variant = products[0].variants[0]
        if (currentRole === 'DATA_ENTRY') {
          localReferencePrice = variant.clearReferencePrice ? null : variant.referencePrice ?? localReferencePrice
          localFactoryPrice = variant.clearFactoryPrice ? null : variant.factoryPrice ?? localFactoryPrice
        } else {
          assert.equal('referencePrice' in variant || 'factoryPrice' in variant || 'clearReferencePrice' in variant || 'clearFactoryPrice' in variant, false)
        }
        return respond([{ id: localProduct.id, name: localProduct.name, revision: 2 }])
      }
      capacitySaves.push(products)
      assert.equal(skipExisting, true, 'Excel 导入必须由后端再次批量跳过已有型号')
      const saved = products.filter(product => product.factoryModel !== lateDuplicateModel)
      localCapacityUsed += saved.length
      return respond(saved.map(product => ({ id: product.factoryModel, name: product.name, revision: 1 })))
    }
    const query = (url.searchParams.get('search') || '').toLowerCase()
    localListRequests++
    localListQueries.push({ page: Number(url.searchParams.get('page') || 1), search: url.searchParams.get('search') || '' })
    if (localListDenial) {
      const denial = localListDenial
      localListDenial = undefined
      await denial.response
      localSessionCheck = denial.sessionCheck
      return route.fulfill({ status: denial.status, json: { code: 401, message: '登录状态待核对' } })
    }
    if (failLocalList) return respond(null, 500)
    if (currentUserId === 'MOCK-USER-B') return respond({ canWrite: false, products: [], hasMore: false, onCount: 0, offCount: 0 })
    const matches = [localProduct.name, localProduct.factoryModel, localProduct.factoryCode].some(value => value.toLowerCase().includes(query))
    const shelfStatus = url.searchParams.get('status') === 'off' ? 'off' : 'on'
    return respond({ canWrite: catalogDealer || staffCanEditLocalProducts, onCount: 1, offCount: 1,
      products: matches ? [{ ...localCatalogRow(), shelfStatus, name: refreshedLocalName || localProduct.name }] : [], hasMore: localListHasMore })
  }
  if (url.pathname === `/api/v1/office/local-products/${localProduct.id}`) {
    return respond({ product: localProduct, variants: [
      { id: 'STANDARD', name: '默认规格', widthMm: 1200, depthMm: 600, heightMm: 450, color: '胡桃色', material: 'PB', referencePrice: localReferencePrice,
        ...(currentRole === 'DATA_ENTRY' ? { factoryPrice: localFactoryPrice } : {}) },
      { id: 'LARGE', name: '加长规格', widthMm: 1400, depthMm: 600, heightMm: 450, color: '深木色', material: '碳晶板' },
    ], images: [localImageId, localSideImageId].map(id => ({ id, mediaType: 'image/png' })),
    canWrite: currentRole !== 'ADMIN' && (catalogDealer || staffCanEditLocalProducts) })
  }
  if ([localImageId, localSideImageId].some(id => url.pathname === `/api/v1/office/local-products/images/${id}`)) {
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9GQAAAAASUVORK5CYII=', 'base64') })
  }
  if (url.pathname === '/api/v1/dicts/material') {
    return respond([{ dictCode: 'PB', dictName: '白蜡木' }])
  }
  if (url.pathname === '/api/v1/dicts/category') return respond([
    { dictCode: 'CODE-1', dictName: '测试字典项' }, { dictCode: 'CODE-2', dictName: '其他测试品类' },
  ])
  if (url.pathname.startsWith('/api/v1/dicts/')) {
    return respond([{ dictCode: 'CODE-1', dictName: '测试字典项' }])
  }
  if (url.pathname === '/api/v1/products/import-batches' && request.method() === 'GET') {
    historicalImportRequests++
    return respond([batchOverview])
  }
  if (url.pathname === '/api/v1/products/import-batches/BATCH-MOCK/status' && request.method() === 'GET') {
    return respond({ ...batchOverview, rows: [
      { excelRowNumber: 2, status: 'success', generatedRspuId: 'PRODUCT-1' },
      { excelRowNumber: 3, status: 'failed', failureReason: '商品名称不能为空' },
    ] })
  }
  if (url.pathname === '/api/v1/products/audit') legacyAuditDetailRequests += 1
  if (url.pathname.startsWith('/api/v1/products') && request.method() !== 'GET') {
    importRequests += 1
    return respond(null, 403)
  }
  if (url.pathname === '/api/v1/products/browse/facets') {
    return respond({
      localCategories: includeLocalFixture ? [localProduct.categoryCode] : [],
      sharedCategories: catalogEnabled ? [...new Set(products.map(product => product.categoryPath?.join(' / ')).filter(Boolean))] : [],
      colors: catalogEnabled ? [...new Set(products.map(product => product.colorPrimaryName).filter(Boolean))] : [],
      sharedUnavailable: false,
    })
  }
  if (url.pathname === '/api/v1/products/browse/suggestions') {
    const search = (url.searchParams.get('search') || '').toLowerCase()
    const limit = Number(url.searchParams.get('limit') || 8)
    if (delaySuggestions) {
      delaySuggestions = false
      await new Promise(resolve => setTimeout(resolve, 350))
    }
    const labels = includeLocalFixture ? [localProduct.name, localProduct.factoryModel, localProduct.factoryCode] : []
    if (url.searchParams.get('includeShared') === 'true' && catalogEnabled) {
      labels.push(...products.filter(product => product.status === 'active').map(product => product.productName))
    }
    return respond(labels.filter(label => !search || label.toLowerCase().includes(search)).slice(0, limit))
  }
  if (url.pathname === '/api/v1/products/browse' && request.method() === 'GET') {
    if (catalogEnabled) catalogPageRequests++
    const systemAdmin = currentRole === 'ADMIN'
    const localCatalog = includeLocalFixture || systemAdmin ? [localCatalogRow()] : []
    const sharedCatalog = listMode === 'success' && catalogEnabled
      ? products.filter(product => !systemAdmin || product.rspuId !== products[0]?.rspuId) : []
    const page = Number(url.searchParams.get('page'))
    const size = Number(url.searchParams.get('size'))
    const search = (url.searchParams.get('search') || '').toLowerCase()
    const color = url.searchParams.get('color')
    const category = url.searchParams.get('category')
    const sharedMatches = sharedCatalog.filter(product => product.status === 'active'
      && (!search || [product.productName, product.rspuCode, product.externalCode, product.rspuId].some(value => value?.toLowerCase().includes(search)))
      && (!category || category === 'shared:' + product.categoryPath?.join(' / '))
      && (!color || color === product.colorPrimaryName))
    const localMatches = localCatalog.filter(product =>
      (!search || [product.name, product.factoryModel].some(value => value.toLowerCase().includes(search)))
      && !color && (!category || category === 'local:' + product.categoryCode))
    const matches = []
    for (let index = 0; index < Math.max(localMatches.length, sharedMatches.length); index++) {
      if (localMatches[index]) matches.push({ local: localMatches[index], shared: null })
      if (sharedMatches[index]) matches.push({ local: null, shared: sharedMatches[index] })
    }
    return respond({ rows: matches.slice((page - 1) * size, page * size), total: matches.length,
      localTotal: localCatalog.length, catalogTotal: localCatalog.length + sharedCatalog.length,
      canManageLocal: !systemAdmin && (catalogDealer || staffCanEditLocalProducts), sharedUnavailable: catalogEnabled && listMode === 'error' })
  }
  if (url.pathname.startsWith('/api/v1/products/PRODUCT-') && request.method() === 'GET') {
    const rspuId = url.pathname.split('/').at(-1)
    const product = products.find(item => item.rspuId === rspuId)
    // 商品记录仅对经销商主号与获授权录入员下发，与后端 ProductQueryService 门控一致。
    const records = catalogDealer || staffCanEditLocalProducts ? { createdAt: '2026-10-12T08:00:00', updatedAt: '2026-10-12T09:00:00' } : {}
    return respond({ ...product, ...records, materialTags: ['PB'], description: '测试配置说明', images: [localImageId, localSideImageId].map((id, index) => ({
      imageId: id, storageUrl: `/api/v1/office/local-products/images/${id}`, primary: index === 0,
    })), variants: [
      { variantId: 'STRUCTURED', displayName: '默认规格', dimensionsText: '1200 × 600 × 450 mm', materialCode: 'PB',
        packageCount: 2, packageVolumeCbm: 0.36, grossWeight: 18, status: 'active' },
      { variantId: 'SUPPLIER', displayName: '供应商规格', sizeText: '供应商尺寸原文', dimensionsText: '1400 × 600 mm', status: 'active', retailPrice: 1360 },
    ] })
  }
  const projectFavoriteIdsMatch = url.pathname.match(/^\/api\/v1\/office\/projects\/([^/]+)\/favorites\/product-ids$/)
  if (projectFavoriteIdsMatch && request.method() === 'GET') {
    const projectId = projectFavoriteIdsMatch[1]
    if (delayNextProjectFavoriteIds) {
      delayNextProjectFavoriteIds = false
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
    return respond(projectFavoriteItems.filter(item => item.projectId === projectId).map(item => item.rspuId).sort())
  }
  const projectFavoriteItemsMatch = url.pathname.match(/^\/api\/v1\/office\/projects\/([^/]+)\/favorites\/items$/)
  if (projectFavoriteItemsMatch && request.method() === 'GET') {
    const projectId = projectFavoriteItemsMatch[1]
    const visible = catalogEnabled ? [...products, localFavoriteProduct] : [localFavoriteProduct]
    return respond(visible.filter(product => projectFavoriteItems.some(item => item.projectId === projectId && item.rspuId === product.rspuId)))
  }
  if (url.pathname === '/api/v1/office/favorites/items' && request.method() === 'GET') {
    const visible = catalogEnabled ? [...products, localFavoriteProduct] : [localFavoriteProduct]
    return respond(visible.filter(product => favoriteItems.some(item => item.rspuId === product.rspuId)))
  }
  const projectFavoriteMatch = url.pathname.match(/^\/api\/v1\/office\/projects\/([^/]+)\/favorites\/((?:PRODUCT-|OFFICE-LOCAL-)[^/]+)$/)
  if (projectFavoriteMatch && request.method() === 'GET') {
    const [, projectId, rspuId] = projectFavoriteMatch
    if (delayNextProjectFavoriteRead) {
      delayNextProjectFavoriteRead = false
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    return respond({ selected: projectFavoriteItems.some(item => item.projectId === projectId && item.rspuId === rspuId) })
  }
  if (projectFavoriteMatch && request.method() === 'PUT') {
    const [, projectId, rspuId] = projectFavoriteMatch
    const selected = request.postDataJSON().selected
    projectFavoriteSaveRequests.push({ projectId, rspuId, selected })
    if (failNextProjectFavoriteSave) {
      failNextProjectFavoriteSave = false
      return respond(null, 503)
    }
    const index = projectFavoriteItems.findIndex(item => item.projectId === projectId && item.rspuId === rspuId)
    if (selected && index < 0) projectFavoriteItems.push({ projectId, rspuId })
    if (!selected && index >= 0) projectFavoriteItems.splice(index, 1)
    return respond({ selected })
  }
  if (url.pathname === '/api/v1/office/favorites/folders' && request.method() === 'GET') {
    if (failNextFavoriteFolders) return respond(null, 503)
    const rspuId = url.searchParams.get('rspuId')
    if (delayedFavoriteRspuId === rspuId) {
      delayedFavoriteRspuId = null
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    return respond(favoriteFolderData(rspuId))
  }
  if (url.pathname === '/api/v1/office/favorites/folders' && request.method() === 'POST') {
    const name = request.postDataJSON().name.trim()
    if (favoriteFolders.some(folder => folder.name === name)) return respond(null, 400)
    const folder = { folderId: `F-CUSTOM-${favoriteFolders.length}`, name, defaultFolder: false }
    if (delayNextFavoriteCreate) {
      delayNextFavoriteCreate = false
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    favoriteFolders.push(folder)
    return respond({ ...folder, itemCount: 0, selected: false })
  }
  if (url.pathname.startsWith('/api/v1/office/favorites/products/') && request.method() === 'PUT') {
    const rspuId = url.pathname.split('/').at(-1)
    const folderIds = request.postDataJSON().folderIds
    favoriteSaveRequests.push({ rspuId, folderIds })
    if (failNextFavoriteSave) {
      failNextFavoriteSave = false
      return respond(null, 503)
    }
    if (delayNextFavoriteSave) {
      delayNextFavoriteSave = false
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    for (let index = favoriteItems.length - 1; index >= 0; index--) {
      if (favoriteItems[index].rspuId === rspuId) favoriteItems.splice(index, 1)
    }
    folderIds.forEach(folderId => favoriteItems.push({ folderId, rspuId }))
    if (!folderIds.length) favoriteTags.delete(`PRODUCT:${rspuId}`)
    return respond(null)
  }
  if (url.pathname === '/api/v1/office/favorites/tags' && request.method() === 'GET') {
    return respond([...favoriteTags].map(([key, tags]) => {
      const separator = key.indexOf(':')
      return { itemType: key.slice(0, separator), itemId: key.slice(separator + 1), tags }
    }))
  }
  const favoriteTagMatch = url.pathname.match(/^\/api\/v1\/office\/favorites\/tags\/(PRODUCT|BUNDLE)\/([^/]+)$/)
  if (favoriteTagMatch && request.method() === 'PUT') {
    const itemId = decodeURIComponent(favoriteTagMatch[2])
    const tags = request.postDataJSON().tags
    favoriteTags.set(`${favoriteTagMatch[1]}:${itemId}`, tags)
    return respond({ itemType: favoriteTagMatch[1], itemId, tags })
  }
  if (url.pathname === '/api/v1/office/favorites/product-ids' && request.method() === 'GET') {
    personalFavoriteIdsRequests += 1
    if (delayNextFavoriteIds) {
      delayNextFavoriteIds = false
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
    return respond([...new Set(favoriteItems.map(item => item.rspuId))].sort())
  }
  if (url.pathname === '/api/v1/office/workspace/shared-catalog') {
    if (request.method() === 'PUT') {
      catalogUpdates.push(request.postDataJSON().enabled)
      if (!catalogDealer || rejectCatalogChange) return respond(null, 503)
      catalogEnabled = request.postDataJSON().enabled
    }
    return respond({ workspaceEnabled: catalogEnabled, dealer: catalogDealer, effectiveVisible: catalogEnabled })
  }
  if (url.pathname === '/api/v1/office/projects/OFFICE-PROJECT-001/canvas') {
    if (route.request().method() === 'GET') return respond(canvasState)
    if (route.request().method() === 'PUT') {
      const payload = route.request().postDataJSON()
      canvasState = { ...payload, projectId: 'OFFICE-PROJECT-001', canvasVersion: String(++canvasVersion) }
      return respond(canvasState)
    }
  }
  if (url.pathname === '/api/v1/office/projects/OFFICE-PROJECT-001/canvas/cart-transaction' && route.request().method() === 'PUT') {
    const { canvas, cart } = route.request().postDataJSON()
    assert.equal(canvas.expectedCanvasVersion, canvasState.canvasVersion)
    canvasState = { ...canvas, projectId: 'OFFICE-PROJECT-001', canvasVersion: String(++canvasVersion), schemeToken: `scheme-${canvasVersion}` }
    return respond({ canvas: canvasState, cart })
  }
  return respond(url.pathname.endsWith('/OFFICE-PROJECT-001') || url.pathname.endsWith('/canvas') ? null : [])
})

async function heading(text) {
  await page.getByRole('heading', { name: text, exact: true }).waitFor()
}

const productCards = () => page.getByRole('list', { name: '商品卡片列表' }).getByRole('listitem')
const mainNav = page.getByRole('navigation', { name: '主导航' })
const productsLink = mainNav.getByRole('link', { name: '产品库', exact: true })

// 加入组合只保留拖拽路径：优先用 Playwright 原生 dragTo 拖到组合卡的 drop 区（li.combo-card 有 @dragover.prevent）。
// 若 HTML5 原生拖拽受卡片内嵌 <a> 或浏览器时序影响未触发 drop，则在同一个 DataTransfer 上按真实顺序派发
// dragstart -> dragover -> drop（补 dragend），让卡片 dragProduct 写入商品 ID、面板 onDrop 读取，不调用组件方法。
async function dragProductCardToCombo(cardSelector, targetSelector, waitAdded) {
  try {
    await page.locator(cardSelector).dragTo(page.locator(targetSelector), { timeout: 8000 })
    await waitAdded({ timeout: 4000 })
    return
  } catch {
    // 原生拖拽未完成，回退到共享 DataTransfer 的 HTML5 拖拽事件序列。
  }
  await page.evaluate(({ source, target }) => {
    const card = document.querySelector(source)
    const dropZone = document.querySelector(target)
    if (!card || !dropZone) throw new Error('拖拽商品卡片或目标组合卡不存在')
    const dataTransfer = new DataTransfer()
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }))
    if (!dataTransfer.getData('application/x-rsdp-product')) throw new Error('卡片 dragstart 未写入商品 ID')
    dropZone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
    dropZone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    card.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer }))
  }, { source: cardSelector, target: targetSelector })
  await waitAdded({ timeout: 10000 })
}


try {
  await page.goto(`${baseUrl}/products`, { waitUntil: 'networkidle' })
  await heading('商品库')
  assert.equal(await page.locator('h1').evaluate(element => element.classList.contains('sr-only')), true, '商品库标题只保留读屏文本')
  assert.equal(await page.getByRole('region', { name: '空间结构树' }).count(), 0, '产品库不显示空间结构树')
  assert.equal(await page.getByRole('region', { name: '项目需求' }).count(), 0, '产品库不显示项目需求')
  const pageSizeSelect = page.getByLabel('每页显示数量')
  await pageSizeSelect.waitFor()
  assert.equal(await pageSizeSelect.locator('option:checked').innerText(), '100 条', '默认每页 100 条')
  await productCards().first().waitFor()
  await pageSizeSelect.selectOption('custom')
  await page.getByLabel('自定义每页数量').fill('20')
  await page.getByLabel('自定义每页数量').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
  assert.equal(await productsLink.getAttribute('aria-current'), 'page')
  assert.equal(await page.getByTestId('workspace-topbar-context').count(), 0)
  assert.equal(await productCards().count(), 20)
  const gridColumnCount = () => page.getByRole('list', { name: '商品卡片列表' }).evaluate(list => getComputedStyle(list).gridTemplateColumns.split(' ').length)
  const columnsAt1440 = await gridColumnCount()
  assert.equal(columnsAt1440, 4, '1440px 宽屏隐藏工作树后，在筛选和收藏栏之间保持四列')
  const firstRow = await productCards().evaluateAll((cards, count) => cards.slice(0, count).map(card => {
    const rect = card.getBoundingClientRect()
    return { x: rect.x, y: rect.y }
  }), columnsAt1440)
  assert.equal(firstRow.length, columnsAt1440)
  assert.equal(firstRow.every(rect => Math.abs(rect.y - firstRow[0].y) < 2), true, '首行商品应位于同一行')
  assert.equal(firstRow.every((rect, index) => index === 0 || rect.x > firstRow[index - 1].x), true, '首行商品应从左到右排列')
  await page.setViewportSize({ width: 2306, height: 960 })
  assert.equal(await gridColumnCount(), 8, '2306px 超宽屏隐藏工作树后显示八列')
  await page.setViewportSize({ width: 1440, height: 960 })
  const categoryFilter = page.locator('[data-testid="filter-chip-category"][data-value="shared:办公家具 / 办公椅"]')
  const colorFilter = page.getByTestId('filter-colors').locator('[data-testid="filter-chip-color"][data-value="深木色"]')
  await categoryFilter.waitFor()
  await categoryFilter.click()
  await productCards().nth(1).waitFor()
  assert.equal(await productCards().count(), 2)
  await colorFilter.click()
  await productCards().getByText('人体工学椅 3', { exact: true }).waitFor()
  assert.equal(await productCards().count(), 1)
  await page.getByLabel('搜索商品名称或编码').fill('RSDP-021')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await heading('没有找到匹配的商品')
  await page.getByRole('button', { name: '清空筛选', exact: true }).click()
  await productCards().nth(19).waitFor()
  assert.equal(await productCards().count(), 20)
  assert.equal(await categoryFilter.getAttribute('aria-pressed'), 'false')
  assert.equal(await colorFilter.getAttribute('aria-pressed'), 'false')
  const catalogFavorites = page.getByRole('complementary', { name: '产品库收藏' })
  const firstCatalogFavorite = () => catalogFavorites.locator('.favorite-entry-main').filter({ hasText: '人体工学椅 1' }).first()
  const openCollections = catalogFavorites.getByRole('button', { name: '打开收藏中心' })
  await openCollections.waitFor()
  assert.equal(await catalogFavorites.getByRole('link', { name: '打开收藏中心' }).count(), 0)
  assert.equal(await catalogFavorites.getByRole('button', { name: '项目收藏', exact: true }).getAttribute('aria-pressed'), 'true')
  const firstCard = productCards().first()
  await firstCard.getByText('人体工学椅 1', { exact: true }).waitFor()
  await firstCard.getByText('¥ 980.00', { exact: true }).waitFor()
  assert.equal(await firstCard.getByText('RSDP-001', { exact: true }).count(), 0, '商品卡片不再展示商品编号')
  assert.equal(await firstCard.getByText('在售', { exact: true }).count(), 0, '商品卡片不再展示在售状态')
  await firstCard.getByText('暂无商品图片', { exact: true }).waitFor()
  await firstCard.getByRole('link', { name: '查看人体工学椅 1详情' }).first().waitFor()

  const favoriteButton = firstCard.getByRole('button', { name: '个人收藏人体工学椅 1' })
  const projectFavoriteButton = firstCard.getByRole('button', { name: '项目收藏人体工学椅 1' })
  await firstCard.getByText('人体工学椅 1', { exact: true }).waitFor()
  assert.equal(await favoriteButton.evaluate(button => getComputedStyle(button).opacity), '0', '爱心默认隐藏')
  assert.equal(await projectFavoriteButton.evaluate(button => getComputedStyle(button).opacity), '0', '项目收藏按钮默认隐藏')
  await firstCard.getByRole('link', { name: '查看人体工学椅 1详情' }).first().hover()
  await page.waitForTimeout(250)
  assert.equal(await favoriteButton.evaluate(button => getComputedStyle(button).opacity), '1', '悬停商品图显示爱心')
  assert.equal(await projectFavoriteButton.evaluate(button => getComputedStyle(button).opacity), '1', '悬停商品图显示项目收藏按钮')
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'false')
  assert.equal(await favoriteButton.locator('svg').count(), 1)
  await page.mouse.move(900, 150)
  await page.waitForTimeout(250)
  assert.equal(await favoriteButton.evaluate(button => getComputedStyle(button).opacity), '0', '移出商品卡后按钮重新隐藏')
  await projectFavoriteButton.focus()
  await page.waitForTimeout(250)
  assert.equal(await projectFavoriteButton.evaluate(button => getComputedStyle(button).opacity), '1', '键盘聚焦时显示收藏按钮')

  await projectFavoriteButton.click()
  const favoriteDialog = page.getByRole('dialog', { name: '收藏商品' })
  const currentProjectRadio = favoriteDialog.getByRole('radio', { name: /默认办公项目/ })
  const productProjectPicker = page.getByTestId('project-favorite-picker')
  await productProjectPicker.waitFor()
  assert.equal(await favoriteDialog.count(), 0, '新增项目收藏只显示项目菜单，不打开完整收藏弹窗')
  assert.equal(await productProjectPicker.getByTestId('project-favorite-option').count(), 2, '项目菜单显示当前用户全部可访问项目')
  assert.equal(await productProjectPicker.getByRole('tab', { name: '个人收藏' }).count(), 0, '项目菜单不显示个人收藏页签')
  await productProjectPicker.getByTestId('project-favorite-option').filter({ hasText: '默认办公项目' }).click()
  await productProjectPicker.waitFor({ state: 'hidden' })
  assert.deepEqual(projectFavoriteSaveRequests[0], { projectId: 'OFFICE-PROJECT-001', rspuId: 'PRODUCT-1', selected: true })
  assert.equal(await projectFavoriteButton.getAttribute('aria-pressed'), 'true')
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'false', '项目收藏不改变个人爱心状态')
  await firstCatalogFavorite().waitFor()
  await catalogFavorites.getByRole('button', { name: '个人收藏', exact: true }).click()
  await catalogFavorites.getByText('暂无收藏，可在商品或组合卡片上加入', { exact: true }).first().waitFor()
  assert.equal(await catalogFavorites.locator('.favorite-entry-main').filter({ hasText: '人体工学椅 1' }).count(), 0)
  await openCollections.click()
  const workflowFavoritesCenter = page.getByRole('region', { name: '收藏中心' })
  await workflowFavoritesCenter.waitFor()
  assert.equal(new URL(page.url()).pathname, '/products')
  assert.equal(await page.locator('.app-sidebar').count(), 0)
  await workflowFavoritesCenter.getByRole('button', { name: '关闭收藏中心', exact: true }).click()

  await projectFavoriteButton.click()
  const secondProjectRadio = favoriteDialog.getByRole('radio', { name: /第二个办公项目/ })
  await secondProjectRadio.waitFor()
  delayNextProjectFavoriteRead = true
  await secondProjectRadio.check()
  assert.equal(await secondProjectRadio.isChecked(), true, '目标项目立即选中')
  const projectReadingButton = favoriteDialog.getByRole('button', { name: '读取中…', exact: true })
  await projectReadingButton.waitFor()
  assert.equal(await projectReadingButton.isDisabled(), true, '读取所选项目时保存按钮显示稳定反馈')
  await favoriteDialog.getByRole('button', { name: '确定收藏', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(projectFavoriteSaveRequests[1], { projectId: 'OFFICE-PROJECT-002', rspuId: 'PRODUCT-1', selected: true })
  assert.equal(await projectFavoriteButton.getAttribute('aria-pressed'), 'true', '保存到其他项目不改变当前项目按钮状态')
  await projectFavoriteButton.click()
  await secondProjectRadio.waitFor()
  await secondProjectRadio.check()
  await favoriteDialog.getByRole('button', { name: '取消收藏', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  failNextProjectFavoriteSave = true
  await projectFavoriteButton.click()
  await currentProjectRadio.waitFor()
  assert.equal(await currentProjectRadio.isChecked(), true, '重新打开时仍默认当前项目')
  await favoriteDialog.getByRole('button', { name: '取消收藏', exact: true }).click()
  await favoriteDialog.getByRole('alert').waitFor()
  assert.equal(await favoriteDialog.isVisible(), true, '项目收藏保存失败保留弹窗')
  assert.equal(await projectFavoriteButton.getAttribute('aria-pressed'), 'true', '项目收藏保存失败不改变旧状态')
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  await favoriteButton.click()
  const productGroupPicker = page.getByTestId('personal-group-picker')
  await productGroupPicker.waitFor()
  assert.equal(await page.getByRole('dialog', { name: '收藏商品' }).count(), 0, '新增个人收藏先选择分组，不直接打开完整弹窗')
  await productGroupPicker.getByTestId('personal-group-option').filter({ hasText: '默认收藏夹' }).click()
  await productGroupPicker.waitFor({ state: 'hidden' })
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'true')
  await firstCatalogFavorite().waitFor()
  await catalogFavorites.getByRole('button', { name: '编辑收藏人体工学椅 1', exact: true }).first().click()
  await favoriteDialog.waitFor()
  assert.equal(await favoriteDialog.getByRole('tab', { name: '个人收藏' }).getAttribute('aria-selected'), 'true')
  await favoriteDialog.getByText('人体工学椅 1', { exact: true }).waitFor()
  await favoriteDialog.getByText('RSDP-001', { exact: true }).waitFor()
  const defaultFolder = favoriteDialog.getByRole('checkbox', { name: /默认收藏夹/ })
  await defaultFolder.waitFor()
  assert.equal(await defaultFolder.isChecked(), true)
  await favoriteDialog.getByRole('button', { name: '新建收藏夹' }).click()
  await favoriteDialog.getByLabel('新建收藏夹名称').fill('我的收藏')
  delayNextFavoriteCreate = true
  await favoriteDialog.getByRole('button', { name: '创建收藏夹' }).click()
  assert.equal(await favoriteDialog.getByRole('button', { name: /确定收藏/ }).isDisabled(), true, '新建分组进行中不能保存旧勾选')
  const customFolder = favoriteDialog.getByRole('checkbox', { name: /我的收藏/ })
  await customFolder.waitFor()
  assert.equal(await customFolder.isChecked(), true)
  await defaultFolder.check()
  await favoriteDialog.getByRole('button', { name: /确定收藏/ }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(favoriteSaveRequests.at(-1), { rspuId: 'PRODUCT-1', folderIds: ['F-DEFAULT', 'F-CUSTOM-1'] })
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'true')
  await firstCatalogFavorite().waitFor()
  await catalogFavorites.locator('.favorite-entry-main').filter({ hasText: '人体工学椅 1' }).nth(1).waitFor()
  await catalogFavorites.getByRole('button', { name: '编辑收藏人体工学椅 1', exact: true }).first().click()
  await favoriteDialog.waitFor()
  assert.equal(await page.getByRole('dialog', { name: '编辑收藏' }).count(), 0, '商品编辑直接打开完整收藏弹窗')
  assert.equal(await favoriteDialog.getByRole('tab', { name: '个人收藏' }).getAttribute('aria-selected'), 'true')
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  await catalogFavorites.getByTestId('favorite-entry-add-tag').first().click()
  const productTagDialog = page.getByRole('dialog', { name: '编辑收藏标签' })
  await productTagDialog.getByTestId('favorite-tag-name').fill('常用，洽谈区、常用')
  await productTagDialog.getByTestId('favorite-tag-save').click()
  await productTagDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(favoriteTags.get('PRODUCT:PRODUCT-1'), ['常用', '洽谈区'])
  await catalogFavorites.locator('[data-testid="favorite-tag"][data-tag="常用"]').click()
  assert.equal(await catalogFavorites.locator('.favorite-entry-main').filter({ hasText: '人体工学椅 1' }).count(), 2, '同一商品在两个分组中共享独立标签')
  await catalogFavorites.getByTestId('favorite-tag-all').click()

  failNextFavoriteSave = true
  await favoriteButton.click()
  const cancelFavoriteDialog = page.getByRole('dialog', { name: '取消收藏' })
  await cancelFavoriteDialog.waitFor()
  assert.equal(await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).count(), 1, '已收藏商品点爱心先进确认弹窗，提供调整收藏夹入口')
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.waitFor()
  await favoriteDialog.getByRole('checkbox', { name: /默认收藏夹/ }).uncheck()
  await favoriteDialog.getByRole('button', { name: /确定收藏/ }).click()
  await favoriteDialog.getByRole('alert').waitFor()
  assert.equal(await favoriteDialog.isVisible(), true)
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'true')
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  const favoriteSaveCount = favoriteSaveRequests.length
  failNextFavoriteFolders = true
  const failedFoldersResponse = page.waitForResponse(response => response.url().includes('/api/v1/office/favorites/folders') && response.request().method() === 'GET' && response.status() === 503)
  await favoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.waitFor()
  await failedFoldersResponse
  await favoriteDialog.getByRole('alert').waitFor()
  failNextFavoriteFolders = false
  assert.equal(await favoriteDialog.getByRole('button', { name: /确定收藏/ }).isDisabled(), true, '分组加载失败时不能保存空选择')
  assert.equal(favoriteSaveRequests.length, favoriteSaveCount)
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  await favoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.getByRole('checkbox', { name: /默认收藏夹/ }).waitFor()
  await favoriteDialog.getByRole('checkbox', { name: /我的收藏/ }).uncheck()
  delayNextFavoriteSave = true
  await favoriteDialog.getByRole('button', { name: /确定收藏/ }).click()
  await page.keyboard.press('Escape')
  assert.equal(await favoriteDialog.isVisible(), true, '保存中按 Esc 不应关闭弹窗')
  await favoriteDialog.waitFor({ state: 'hidden' })

  delayedFavoriteRspuId = 'PRODUCT-1'
  await favoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.getByText('正在加载收藏夹…', { exact: true }).waitFor()
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })
  const secondFavoriteButton = productCards().nth(1).getByRole('button', { name: '个人收藏简约办公桌 2' })
  await secondFavoriteButton.click()
  await productGroupPicker.getByTestId('personal-group-option').filter({ hasText: '默认收藏夹' }).click()
  await productGroupPicker.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'true')
  assert.deepEqual(favoriteSaveRequests.at(-1), { rspuId: 'PRODUCT-2', folderIds: ['F-DEFAULT'] }, '商品 A 的迟到响应不影响商品 B 选择分组')

  await page.reload({ waitUntil: 'networkidle' })
  await catalogFavorites.getByRole('button', { name: '个人收藏', exact: true }).click()
  await catalogFavorites.locator('[data-testid="favorite-tag"][data-tag="常用"]').waitFor()
  const personalRequestsBeforeProjectSwitch = personalFavoriteIdsRequests
  await page.evaluate(async () => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push('/products?floorId=OFFICE-PROJECT-002-FLOOR')
  })
  await page.waitForURL('**/products?floorId=OFFICE-PROJECT-002-FLOOR')
  await page.waitForFunction(() => document.querySelector('[aria-label="项目收藏人体工学椅 1"]')?.getAttribute('aria-pressed') === 'false')
  await page.waitForTimeout(300)
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'true', '原地切换到项目 B 后个人爱心仍保留')
  assert.equal(personalFavoriteIdsRequests, personalRequestsBeforeProjectSwitch, '原地项目切换不得重新请求个人收藏')
  await page.evaluate(async () => {
    const router = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router
    await router.push('/products?floorId=OFFICE-PROJECT-001')
  })
  await page.waitForURL('**/products?floorId=OFFICE-PROJECT-001')
  await page.waitForFunction(() => document.querySelector('[aria-label="项目收藏人体工学椅 1"]')?.getAttribute('aria-pressed') === 'true')
  await page.waitForTimeout(300)
  assert.equal(await favoriteButton.getAttribute('aria-pressed'), 'true')
  assert.equal(personalFavoriteIdsRequests, personalRequestsBeforeProjectSwitch, '返回项目 A 也不得重新请求个人收藏')

  if (!favoriteItems.some(item => item.rspuId === 'PRODUCT-2')) favoriteItems.push({ folderId: 'F-DEFAULT', rspuId: 'PRODUCT-2' })
  if (!projectFavoriteItems.some(item => item.projectId === 'OFFICE-PROJECT-001' && item.rspuId === 'PRODUCT-2')) {
    projectFavoriteItems.push({ projectId: 'OFFICE-PROJECT-001', rspuId: 'PRODUCT-2' })
  }
  delayNextFavoriteIds = true
  delayNextProjectFavoriteIds = true
  await page.goto(`${baseUrl}/products?floorId=OFFICE-PROJECT-001`, { waitUntil: 'domcontentloaded' })
  await firstCard.getByText('人体工学椅 1', { exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="项目收藏人体工学椅 1"]')?.getAttribute('aria-pressed') === 'true')
  await projectFavoriteButton.click()
  await currentProjectRadio.waitFor()
  await favoriteDialog.getByRole('button', { name: '取消收藏', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })
  const secondProjectFavoriteButton = productCards().nth(1).getByRole('button', { name: '项目收藏简约办公桌 2' })
  await page.waitForFunction(() => document.querySelector('[aria-label="项目收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'true')
  assert.equal(await secondProjectFavoriteButton.getAttribute('aria-pressed'), 'true', '项目保存后重新核验完整列表，不丢弃其他收藏')
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏人体工学椅 1"]')?.getAttribute('aria-pressed') === 'true')
  await favoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.getByRole('checkbox', { name: /默认收藏夹/ }).waitFor()
  await favoriteDialog.getByRole('button', { name: /确定收藏/ }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'true')
  assert.equal(await secondFavoriteButton.getAttribute('aria-pressed'), 'true', '个人保存后重新核验完整列表，不丢弃其他收藏')

  // 实心爱心点击 → 取消收藏确认弹窗（不再直接打开收藏夹弹窗）
  const personalSaveCountBeforeConfirm = favoriteSaveRequests.length
  await secondFavoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  assert.equal(await cancelFavoriteDialog.getByText('所有个人收藏夹', { exact: false }).count(), 1, '确认弹窗说明将从所有个人收藏夹移除')
  assert.equal(await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).count(), 1, '确认弹窗提供调整收藏夹入口')
  await cancelFavoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await cancelFavoriteDialog.waitFor({ state: 'hidden' })
  assert.equal(favoriteSaveRequests.length, personalSaveCountBeforeConfirm, '点取消不发送保存请求')
  assert.equal(await secondFavoriteButton.getAttribute('aria-pressed'), 'true', '取消后爱心保持实心')

  await secondFavoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '确认取消收藏' }).click()
  await cancelFavoriteDialog.waitFor({ state: 'hidden' })
  assert.deepEqual(favoriteSaveRequests.at(-1), { rspuId: 'PRODUCT-2', folderIds: [] }, '确认后保存空收藏夹列表')
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'false')
  assert.equal(await secondFavoriteButton.getAttribute('aria-pressed'), 'false', '确认后爱心变回空心')

  favoriteItems.push({ folderId: 'F-DEFAULT', rspuId: 'PRODUCT-2' })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'true')
  failNextFavoriteSave = true
  await secondFavoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '确认取消收藏' }).click()
  await cancelFavoriteDialog.getByRole('alert').waitFor()
  assert.equal(await cancelFavoriteDialog.isVisible(), true, '取消收藏失败保留确认弹窗')
  assert.equal(await secondFavoriteButton.getAttribute('aria-pressed'), 'true', '失败不改变爱心状态')
  await cancelFavoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await cancelFavoriteDialog.waitFor({ state: 'hidden' })

  delayNextFavoriteSave = true
  await secondFavoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '确认取消收藏' }).click()
  await page.keyboard.press('Escape')
  assert.equal(await cancelFavoriteDialog.isVisible(), true, '保存中按 Esc 不关闭确认弹窗')
  await cancelFavoriteDialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'false')

  favoriteItems.push({ folderId: 'F-DEFAULT', rspuId: 'PRODUCT-2' })
  await page.reload({ waitUntil: 'networkidle' })
  await pageSizeSelect.selectOption('custom')
  await page.getByLabel('自定义每页数量').fill('20')
  await page.getByLabel('自定义每页数量').press('Enter')
  await page.waitForFunction(() => document.body.innerText.includes('正在显示 1–20'))
  await page.waitForFunction(() => document.querySelector('[aria-label="个人收藏简约办公桌 2"]')?.getAttribute('aria-pressed') === 'true')
  await secondFavoriteButton.click()
  await cancelFavoriteDialog.waitFor()
  await cancelFavoriteDialog.getByRole('button', { name: '调整收藏夹' }).click()
  await favoriteDialog.waitFor()
  assert.equal(await favoriteDialog.getByRole('tab', { name: '个人收藏' }).getAttribute('aria-selected'), 'true', '调整收藏夹打开弹窗个人页签')
  assert.equal(await favoriteDialog.getByRole('checkbox', { name: /默认收藏夹/ }).isChecked(), true)
  await favoriteDialog.getByRole('button', { name: '取消', exact: true }).click()
  await favoriteDialog.waitFor({ state: 'hidden' })

  const catalogSwitch = page.getByRole('switch', { name: '公共库' })
  await catalogSwitch.waitFor()
  assert.equal(await catalogSwitch.getAttribute('aria-checked'), 'true')
  assert.equal(await page.getByRole('link', { name: '手工录入' }).count(), 0)
  rejectCatalogChange = true
  await catalogSwitch.click()
  await page.getByRole('alert').waitFor()
  assert.equal(await catalogSwitch.getAttribute('aria-checked'), 'true')
  assert.equal(await productCards().count(), 20)
  rejectCatalogChange = false
  includeLocalFixture = true
  const catalogMain = page.getByRole('region', { name: '商品列表' })
  const localCard = catalogMain.getByRole('link', { name: `查看${localProduct.name}详情` })
  const sharedCard = catalogMain.getByRole('link', { name: '查看人体工学椅 1详情' })
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await localCard.waitFor()
  await sharedCard.waitFor()
  assert.equal(await productCards().count(), 20)
  const catalogSearch = page.getByLabel('搜索商品名称或编码')
  await catalogSearch.fill('人体工学椅')
  await page.getByRole('listbox').getByRole('button', { name: '人体工学椅 1', exact: true }).waitFor()
  await catalogSearch.press('ArrowDown')
  await catalogSearch.press('Enter')
  await sharedCard.waitFor()
  assert.equal(await catalogSearch.inputValue(), '人体工学椅 1')
  await catalogSearch.fill('本地样品')
  await page.getByRole('listbox').waitFor()
  const enterRequest = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('search') === '本地样品'
  })
  await catalogSearch.press('Enter')
  await enterRequest
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  await catalogSearch.fill('本地样品')
  const suggestionButton = page.getByRole('listbox').getByRole('button', { name: localProduct.name, exact: true })
  await suggestionButton.waitFor()
  const suggestionBox = await suggestionButton.boundingBox()
  assert.ok(suggestionBox)
  await page.mouse.click(suggestionBox.x + suggestionBox.width / 2, suggestionBox.y + suggestionBox.height / 2)
  await page.waitForURL(url => url.pathname === '/products')
  await localCard.waitFor()
  await page.waitForTimeout(250)
  assert.equal(await page.getByRole('listbox').count(), 0, '选择联想词后下拉框应关闭')
  await catalogSearch.fill('local-00')
  const modelSuggestion = page.getByRole('listbox').getByRole('button', { name: localProduct.factoryModel, exact: true })
  await modelSuggestion.waitFor()
  const modelSearch = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('search') === localProduct.factoryModel
  })
  await modelSuggestion.click()
  await modelSearch
  await sharedCard.waitFor({ state: 'hidden' })
  await localCard.waitFor()
  assert.equal(await catalogSearch.inputValue(), localProduct.factoryModel)
  assert.equal(await productCards().count(), 1, '点击型号推荐词后只显示该型号商品')

  // 新输入立即回车时不能采用上一轮联想词。
  await catalogSearch.fill('本地样品')
  await page.getByRole('listbox').getByRole('button', { name: localProduct.name, exact: true }).waitFor()
  const rawSearch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse'
    && new URL(response.url()).searchParams.get('search') === 'RAW-NEW')
  await catalogSearch.evaluate(element => {
    element.value = 'RAW-NEW'
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
  })
  await rawSearch
  assert.equal(await catalogSearch.inputValue(), 'RAW-NEW')

  // 失焦后，迟到的联想响应不能重新打开下拉。
  delaySuggestions = true
  const delayedSuggestion = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/products/browse/suggestions')
  await catalogSearch.fill('本地样品')
  await delayedSuggestion
  await catalogSearch.evaluate(element => element.blur())
  await page.waitForTimeout(500)
  assert.equal(await page.getByRole('listbox').count(), 0, '失焦后迟到响应不得重新打开联想词')

  // IME 组字期间的 Enter 不能提交商品搜索。
  const catalogRequestsBeforeIme = catalogPageRequests
  await catalogSearch.evaluate(element => {
    element.value = '本地样品'
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
  })
  await page.waitForTimeout(250)
  assert.equal(catalogPageRequests, catalogRequestsBeforeIme, '商品库 IME 选字回车不得提交')

  await catalogSearch.fill('local-001')
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/products/browse'
      && new URL(response.url()).searchParams.get('search') === 'local-001'),
    catalogSearch.press('Enter'),
  ])
  await sharedCard.waitFor({ state: 'hidden' })
  await localCard.waitFor()
  assert.equal(await productCards().count(), 1)
  await page.getByRole('button', { name: '清空条件' }).click()
  await sharedCard.waitFor()

  const catalogRequestsBeforeClose = catalogPageRequests
  await catalogSwitch.click()
  await page.getByRole('switch', { name: '公共库', checked: false }).waitFor()
  await localCard.waitFor()
  assert.equal(await catalogSwitch.getAttribute('aria-checked'), 'false')
  assert.equal(await productCards().count(), 1)
  assert.equal(await sharedCard.count(), 0)
  assert.equal(catalogPageRequests, catalogRequestsBeforeClose)
  await page.getByRole('link', { name: '管理本地商品' }).waitFor()
  catalogDealer = false
  await page.reload({ waitUntil: 'networkidle' })
  await localCard.waitFor()
  assert.equal(await catalogSwitch.count(), 0)
  assert.equal(await page.getByRole('link', { name: '管理本地商品' }).count(), 0)
  const localPersonal = page.getByRole('button', { name: `个人收藏${localProduct.name}` })
  await localPersonal.click()
  await productGroupPicker.getByTestId('personal-group-option').filter({ hasText: '默认收藏夹' }).click()
  await productGroupPicker.waitFor({ state: 'hidden' })
  assert.deepEqual(favoriteSaveRequests.at(-1), { rspuId: localCollectionId, folderIds: ['F-DEFAULT'] })
  const localProjectFavorite = page.getByRole('button', { name: `项目收藏${localProduct.name}` })
  await localProjectFavorite.click()
  await productProjectPicker.getByTestId('project-favorite-option').filter({ hasText: '默认办公项目' }).click()
  await productProjectPicker.waitFor({ state: 'hidden' })
  assert.equal(projectFavoriteSaveRequests.at(-1).rspuId, localCollectionId)
  const localDraggableCard = page.getByTestId(`product-card-${localCollectionId}`)
  await localDraggableCard.waitFor()
  assert.equal(await localDraggableCard.getAttribute('draggable'), 'true', '商品卡片开启 HTML5 拖拽')
  assert.equal(await page.getByRole('button', { name: `加入组合 ${localProduct.name}` }).count(), 0, '卡片底部加入组合按钮已移除')
  // ProductComboPanel 的 drop 处理不变：只有已有组合卡接收拖入并直接按首个规格入组，不弹命名/选规格弹窗。
  // 因此先用面板真实创建入口验证「命名组合」，再拖入商品验证 onDrop 直接入组；移除拖入项后走选规格弹窗验证 LARGE。
  const bundlesPanel = page.getByTestId('combo-panel')
  await bundlesPanel.getByRole('button', { name: '创建新的组合' }).click()
  const bundleNameDialog = page.getByRole('dialog', { name: '命名组合' })
  await bundleNameDialog.getByRole('textbox', { name: '组合名称' }).fill('本地茶几组合')
  await bundleNameDialog.getByRole('button', { name: '确认', exact: true }).click()
  await bundleNameDialog.waitFor({ state: 'hidden' })
  const comboCard = bundlesPanel.getByTestId('combo-card').first()
  await comboCard.waitFor()
  await dragProductCardToCombo(`[data-testid="product-card-${localCollectionId}"]`,
    '[data-testid="combo-panel"] [data-testid="combo-card"]',
    opts => comboCard.getByRole('link', { name: `查看${localProduct.name}详情` }).waitFor(opts))
  assert.equal(savedBundles.at(-1).items[0].rspuId, localCollectionId)
  assert.equal(savedBundles.at(-1).items[0].variantId, 'STANDARD', '拖拽入组默认取首个规格 STANDARD')
  await comboCard.getByRole('button', { name: `移除${localProduct.name}`, exact: true }).click()
  await comboCard.getByRole('link', { name: `查看${localProduct.name}详情` }).waitFor({ state: 'hidden' })
  await comboCard.getByRole('button', { name: '添加商品', exact: true }).first().click()
  const bundlePicker = page.getByRole('dialog', { name: '选择商品' })
  await bundlePicker.getByRole('checkbox', { name: localProduct.name, exact: true }).check()
  await bundlePicker.getByRole('combobox', { name: '选择商品规格' }).selectOption('LARGE')
  await bundlePicker.getByRole('button', { name: '确认加入', exact: true }).click()
  await bundlePicker.waitFor({ state: 'hidden' })
  assert.equal(savedBundles.at(-1).items[0].rspuId, localCollectionId)
  assert.equal(savedBundles.at(-1).items[0].variantId, 'LARGE')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await localPersonal.getAttribute('aria-pressed'), 'true')
  assert.equal(await localProjectFavorite.getAttribute('aria-pressed'), 'true')
  const bundleProductLink = bundlesPanel.getByRole('link', { name: `查看${localProduct.name}详情` })
  await bundleProductLink.waitFor()
  assert.equal(await bundleProductLink.getAttribute('href'),
    `/products/local/${localProduct.id}?from=catalog`)
  await page.goto(`${baseUrl}/favorites`)
  const savedLocalCard = page.getByRole('list', { name: '收藏商品列表' }).getByRole('link', { name: `查看${localProduct.name}详情` }).first()
  await savedLocalCard.waitFor()
  assert.equal(await savedLocalCard.getAttribute('href'), `/products/local/${localProduct.id}?from=catalog`)
  await page.goto(`${baseUrl}/products`)
  await localCard.waitFor()
  await page.getByLabel('搜索商品名称或编码').fill('无匹配型号')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await heading('没有找到匹配的商品')
  await page.getByLabel('搜索商品名称或编码').fill('local-001')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await localCard.waitFor()
  await localCard.getByText('¥ 1,380.50', { exact: true }).waitFor()
  await localCard.click()
  await heading(localProduct.name)
  const localDimensions = page.getByTestId('catalog-product-dimensions')
  assert.equal(await localDimensions.innerText(), '1200 × 600 × 450 mm')
  await page.getByText('¥ 1,380.50', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: '选择规格' }).selectOption('LARGE')
  assert.equal(await localDimensions.innerText(), '1400 × 600 × 450 mm')
  await page.getByText('价格待补', { exact: true }).waitFor()
  await page.getByText('碳晶板', { exact: true }).waitFor()
  const secondaryImage = page.getByRole('button', { name: '查看商品图片 2' })
  await secondaryImage.click()
  assert.equal(await secondaryImage.getAttribute('aria-pressed'), 'true')
  const enlargeImage = page.getByRole('button', { name: `放大${localProduct.name}图片` })
  await enlargeImage.waitFor()
  const magnifier = page.getByTestId('product-image-magnifier')
  await enlargeImage.hover()
  const desktopLens = await magnifier.boundingBox()
  assert.equal(desktopLens?.width, 300)
  assert.equal(desktopLens?.height, 300)
  await page.setViewportSize({ width: 1440, height: 296 })
  await enlargeImage.hover()
  const shortWindowLens = await magnifier.boundingBox()
  assert.equal(shortWindowLens?.width, 280)
  assert.equal(shortWindowLens?.height, 280)
  assert.equal(shortWindowLens?.y, 8)
  await page.setViewportSize({ width: 1440, height: 960 })
  await enlargeImage.focus()
  await page.keyboard.press('Enter')
  const zoomDialog = page.getByRole('dialog', { name: `${localProduct.name}图片完整预览` })
  await zoomDialog.waitFor()
  await page.keyboard.press('Escape')
  await zoomDialog.waitFor({ state: 'hidden' })
  assert.equal(await enlargeImage.evaluate(element => document.activeElement === element), true)
  await page.setViewportSize({ width: 390, height: 900 })
  await enlargeImage.hover()
  const narrowWindowLens = await magnifier.boundingBox()
  assert.ok(narrowWindowLens && narrowWindowLens.x >= 8 && narrowWindowLens.x + narrowWindowLens.width <= 382)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.equal(await localDimensions.innerText(), '1400 × 600 × 450 mm')
  await page.setViewportSize({ width: 1440, height: 960 })
  assert.equal(await page.getByRole('link', { name: '编辑商品' }).count(), 0)
  assert.equal(await page.getByLabel('宽（mm）').count(), 0)
  await page.waitForFunction(name => Array.from(document.images).some(img => img.alt === name && img.naturalWidth > 0), localProduct.name + '图片')
  assert.equal(catalogPageRequests, catalogRequestsBeforeClose)
  await page.goto(`${baseUrl}/products/local?edit=${localProduct.id}`)
  await page.getByRole('alert').filter({ hasText: '当前账号没有商品编辑权限' }).waitFor()
  assert.equal(await page.getByTestId('app-sidebar').count(), 0, '本地商品管理不显示项目工作树')
  assert.equal(await page.getByRole('button', { name: '保存', exact: true }).count(), 0)
  staffCanEditLocalProducts = true
  await page.goto(`${baseUrl}/products/local/${localProduct.id}?from=catalog`)
  await page.getByRole('link', { name: '编辑商品' }).waitFor()
  assert.equal(await page.getByTestId('app-sidebar').count(), 0, '本地商品详情也不显示项目工作树')
  await page.getByRole('link', { name: '编辑商品' }).click()
  await heading('编辑商品')
  assert.equal(await page.getByLabel('宽（mm）').first().inputValue(), '1200')
  assert.equal(await page.getByLabel('宽（mm）').first().isEnabled(), true)
  assert.equal(await page.getByLabel('出厂价（元）').count(), 0)
  assert.equal(await page.getByLabel('售价（元）').count(), 0)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('商品已保存', { exact: true }).waitFor()
  assert.equal(localReferencePrice, 1380.5)
  currentRole = 'DATA_ENTRY'
  await page.goto(`${baseUrl}/products/local?edit=${localProduct.id}`)
  await heading('编辑商品')
  assert.equal(await page.getByLabel('出厂价（元）').first().inputValue(), '800')
  assert.equal(await page.getByLabel('售价（元）').first().inputValue(), '1380.5')
  await page.getByLabel('出厂价（元）').first().fill('825.25')
  await page.getByLabel('售价（元）').first().fill('1420.5')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('¥ 1,420.50', { exact: true }).waitFor()
  assert.equal(localReferencePrice, 1420.5)
  assert.equal(localFactoryPrice, 825.25)
  await page.goto(`${baseUrl}/products/local?edit=${localProduct.id}`)
  await heading('编辑商品')
  await page.getByLabel('出厂价（元）').first().fill('')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('商品已保存', { exact: true }).waitFor()
  assert.equal(localFactoryPrice, null)
  assert.equal(localReferencePrice, 1420.5)
  currentRole = 'USER'
  staffCanEditLocalProducts = false
  await page.goto(`${baseUrl}/products`)
  await localCard.waitFor()
  assert.equal(await sharedCard.count(), 0)
  catalogDealer = true
  await page.reload({ waitUntil: 'networkidle' })
  await catalogSwitch.click()
  await sharedCard.waitFor()
  await localCard.waitFor()
  assert.equal(await catalogSwitch.getAttribute('aria-checked'), 'true')
  assert.deepEqual(catalogUpdates, [false, false, true])
  catalogDealer = false
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await catalogSwitch.count(), 0)
  await localCard.waitFor()
  await sharedCard.waitFor()

  const waitForCatalogPage = (pageNumber, size, search = null) => page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/products/browse' && url.searchParams.get('page') === String(pageNumber) &&
      url.searchParams.get('size') === String(size) && url.searchParams.get('search') === search
  })
  await page.getByLabel('每页显示数量').selectOption('custom')
  await page.getByLabel('自定义每页数量').fill('10')
  await page.getByLabel('自定义每页数量').press('Enter')
  await productCards().nth(9).waitFor()
  assert.equal(await productCards().count(), 10)
  await Promise.all([waitForCatalogPage(2, 10), page.getByRole('button', { name: '下一页', exact: true }).click()])
  await page.getByText('11–20', { exact: true }).waitFor()
  assert.equal(await productCards().count(), 10)
  await Promise.all([
    waitForCatalogPage(1, 10, 'RSDP-002'),
    (async () => {
      await page.getByLabel('搜索商品名称或编码').fill('RSDP-002')
      await page.getByLabel('搜索商品名称或编码').press('Enter')
    })(),
  ])
  await page.getByRole('link', { name: '查看简约办公桌 2详情' }).first().waitFor()
  assert.equal(await productCards().count(), 1)
  await page.getByRole('link', { name: '查看简约办公桌 2详情' }).first().click()
  await heading('简约办公桌 2')
  await page.getByText('在售', { exact: true }).waitFor()
  const sharedInfo = page.getByRole('region', { name: '商品资料', exact: true })
  await sharedInfo.getByText('¥ 1,080.00', { exact: true }).waitFor()
  const sharedSpecs = page.getByRole('region', { name: '商品规格', exact: true })
  await sharedSpecs.getByText('¥ 1,080.00', { exact: true }).waitFor()
  const sharedDimensions = sharedSpecs.getByTestId('catalog-product-dimensions')
  assert.equal(await sharedDimensions.innerText(), '1200 × 600 × 450 mm')
  for (const value of ['白蜡木', '包数', '体积（CBM）', '0.36', '重量（原表值）', '18', '有效']) {
    await sharedSpecs.getByText(value, { exact: true }).waitFor()
  }
  await sharedSpecs.getByRole('combobox', { name: '选择规格' }).selectOption('SUPPLIER')
  await sharedInfo.getByText('¥ 1,360.00', { exact: true }).waitFor()
  await sharedSpecs.getByText('¥ 1,360.00', { exact: true }).waitFor()
  assert.equal(await sharedDimensions.innerText(), '供应商尺寸原文')
  assert.equal(await sharedSpecs.getByText('包数', { exact: true }).count(), 0)
  assert.equal(await sharedSpecs.getByText('见商品资料', { exact: true }).count(), 0, '规格缺少材质时直接回落商品材质')
  await sharedSpecs.getByText('白蜡木', { exact: true }).waitFor()
  await page.getByRole('button', { name: '查看商品图片 2' }).click()
  await page.getByRole('button', { name: '放大简约办公桌 2图片' }).click()
  await page.getByRole('dialog', { name: '简约办公桌 2图片完整预览' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('region', { name: '商品资料' }).getByText('测试配置说明', { exact: true }).waitFor()
  assert.equal(await page.getByText('商品来源', { exact: true }).count(), 0, '详情页不再展示商品来源')
  await page.getByRole('region', { name: '商品资料' }).getByText('白蜡木', { exact: true }).waitFor()
  assert.equal(await page.getByText('商品记录', { exact: true }).count(), 0, '普通账号看不到商品记录')
  staffCanEditLocalProducts = true
  await page.reload({ waitUntil: 'networkidle' })
  await heading('简约办公桌 2')
  await page.getByText('商品记录', { exact: true }).click()
  await page.getByText('更新时间', { exact: true }).waitFor()
  staffCanEditLocalProducts = false
  await page.setViewportSize({ width: 390, height: 900 })
  const infoBox = await page.getByRole('region', { name: '商品资料' }).boundingBox()
  const specBox = await sharedSpecs.boundingBox()
  assert.ok(specBox.y < infoBox.y, '窄屏优先展示公共商品规格')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.setViewportSize({ width: 1440, height: 960 })
  assert.equal(await page.getByRole('link', { name: '编辑商品' }).count(), 0)
  assert.equal(await page.getByText('审核状态', { exact: true }).count(), 0)

  const detailRequests = []
  const recordDetailRequest = request => {
    if (request.method() === 'GET') detailRequests.push(new URL(request.url()).pathname)
  }
  page.on('request', recordDetailRequest)
  await page.reload({ waitUntil: 'networkidle' })
  await heading('简约办公桌 2')
  page.off('request', recordDetailRequest)
  const detailPath = `/api/v1${new URL(page.url()).pathname}`
  assert.equal(detailRequests.filter(path => path === detailPath).length, 1, '直达商品详情只加载一次')
  assert.ok(!detailRequests.some(path => path === '/api/v1/office/products' || /\/(?:canvas|cart|budgets)$/.test(path)), '商品详情无需加载楼层数据或项目预算')

  const detailBack = page.getByRole('link', { name: '返回商品库' })
  const detailBackBox = await detailBack.boundingBox()
  const detailBackRadius = Number.parseFloat(await detailBack.evaluate(element => getComputedStyle(element).borderRadius))
  assert.ok(detailBackBox && Math.abs(detailBackBox.width - detailBackBox.height) <= 1, '商品详情返回按钮应为等宽高')
  assert.ok(detailBackRadius >= detailBackBox.width / 2 - 1, '商品详情返回按钮应为圆形')
  await detailBack.click()
  await page.getByLabel('搜索商品名称或编码').fill('不存在的商品')
  await page.getByLabel('搜索商品名称或编码').press('Enter')
  await heading('没有找到匹配的商品')
  await page.getByRole('button', { name: '清空筛选' }).click()
  // 上面在详情页做过整页 reload，内存中的列表缓存已清空，每页条数回默认 100（每页设置不做本地持久化）。
  assert.equal(await page.getByLabel('每页显示数量').locator('option:checked').innerText(), '100 条', '整页刷新后每页条数回默认 100')
  await productCards().first().waitFor()
  const summaryText = await page.locator('[aria-label="商品分页"]').innerText()
  const totalActive = Number(summaryText.match(/共\s*(\d+)\s*件商品/)?.[1])
  assert.ok(totalActive > 0, '清空筛选后恢复在售列表')
  assert.equal(await productCards().count(), Math.min(100, totalActive), '清空筛选后按当前每页条数展示')
  assert.equal(await page.getByLabel('筛选商品状态').count(), 0, '商品库不再提供在售状态筛选')

  // 回归：离开产品库再点击顶栏「产品库」SPA 返回，全程不改变视口大小，三栏高度仍贴合视口剩余空间，下方不留大片空白。
  const assertCatalogFillsViewport = async label => {
    const split = page.locator('.catalog-split')
    await split.waitFor()
    await productCards().first().waitFor()
    await page.locator('[aria-label="商品分页"]').waitFor()
    await page.waitForFunction(() => {
      const element = document.querySelector('.catalog-split')
      if (!element) return false
      const rect = element.getBoundingClientRect()
      const expected = Math.max(320, Math.floor(window.innerHeight - rect.top - 20))
      return Math.abs(rect.height - expected) <= 2
    }, null, { timeout: 5000 })
    const metrics = await page.evaluate(() => {
      const splitRect = document.querySelector('.catalog-split').getBoundingClientRect()
      const mainRect = document.querySelector('.catalog-main').getBoundingClientRect()
      const pagerRect = document.querySelector('[aria-label="商品分页"]').getBoundingClientRect()
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        height: splitRect.height,
        bottom: splitRect.bottom,
        mainBottom: mainRect.bottom,
        pagerBottom: pagerRect.bottom,
        expected: Math.max(320, Math.floor(window.innerHeight - splitRect.top - 20)),
      }
    })
    assert.deepEqual([metrics.innerWidth, metrics.innerHeight], [1440, 960], `${label}：全程未改变视口大小`)
    assert.ok(Math.abs(metrics.height - metrics.expected) <= 2,
      `${label}：三栏高度应约等于 window.innerHeight - split顶部 - 20（实际 ${metrics.height}，期望 ${metrics.expected}）`)
    assert.ok(Math.abs(metrics.mainBottom - metrics.bottom) <= 2, `${label}：商品列底部应与三栏底部对齐`)
    assert.ok(Math.abs(metrics.pagerBottom - metrics.bottom) <= 2, `${label}：分页区应贴在商品区底部，下方无大段空白`)
  }
  const workbenchLink = mainNav.getByRole('link', { name: '项目工作台', exact: true })
  await workbenchLink.click()
  await page.getByTestId('project-bench-overview').waitFor()
  assert.equal(new URL(page.url()).pathname === '/products', false, '已离开产品库页面')
  await productsLink.click()
  await page.waitForURL(url => url.pathname === '/products')
  await heading('商品库')
  await assertCatalogFillsViewport('SPA 离开后再点回产品库')

  await workbenchLink.click()
  const workbench = page.getByTestId('project-bench-overview')
  await workbench.getByRole('heading', { name: '默认办公项目', exact: true }).waitFor()
  assert.equal(await workbench.getByTestId('project-overview-drawing').count(), 0, '总览不再显示当前楼层图纸卡片')
  assert.equal(await workbench.getByTestId('floor-reference-editor').count(), 1, '总览保留楼层参考图')
  assert.equal(await page.getByTestId('project-overview-sidebar').count(), 0, '总览不再显示右侧项目需求栏')
  await page.getByTestId('app-sidebar').getByTestId('spatial-structure-tree').waitFor()
  await page.getByTestId('app-sidebar').getByTestId('project-requirements-section').waitFor()
  const benchPage = page.getByTestId('project-bench-page')
  const benchPageBox = await benchPage.boundingBox()
  assert.ok(benchPageBox)
  await page.setViewportSize({ width: 390, height: 960 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '总览不得造成页面横向溢出')
  await page.setViewportSize({ width: 1440, height: 960 })
  assert.equal(await workbenchLink.getAttribute('aria-current'), 'page')
  assert.match(await workbench.getByTestId('project-reference-budget').innerText(), /124,331\.15/)
  const fixedCover = workbench.getByTestId('project-overview-fixed-image')
  await fixedCover.waitFor()
  await fixedCover.evaluate(image => image.decode())
  assert.equal(await fixedCover.evaluate(image => image.naturalWidth), 865)
  assert.equal(await fixedCover.evaluate(image => image.naturalHeight), 481)
  const fixedCoverSrc = await fixedCover.getAttribute('src')
  assert.match(fixedCoverSrc, /project-reference-cover.*\.png/)
  assert.equal(retiredProjectImageRequests, 0, '历史项目图片字段不得再触发图片读取')
  assert.equal(await workbench.getByText('暂无项目参考图', { exact: true }).count(), 0)
  assert.equal(await workbench.getByRole('button', { name: '项目需求录入与更新', exact: true }).count(), 0,
    '空间规划不再提供项目需求录入入口')
  await page.getByTestId('app-sidebar').getByRole('link', { name: '返回项目列表', exact: true }).click()
  const projectList = page.getByRole('region', { name: '项目列表', exact: true })
  await projectList.getByRole('button', { name: '进入项目 第二个办公项目', exact: true }).click()
  await workbench.getByRole('heading', { name: '第二个办公项目', exact: true }).waitFor()
  assert.equal(await workbench.getByTestId('project-overview-fixed-image').getAttribute('src'), fixedCoverSrc,
    '不同项目始终显示同一张前端固定参考图')
  await page.getByTestId('app-sidebar').getByRole('link', { name: '返回项目列表', exact: true }).click()
  await projectList.getByRole('button', { name: '进入项目 默认办公项目', exact: true }).click()
  await page.goto(baseUrl + '/workspace/project-bench?view=drawing&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await page.waitForURL(url => url.pathname === '/workspace/project-bench' && url.searchParams.get('view') === 'overview'
    && url.searchParams.get('floorId') === 'OFFICE-PROJECT-001', { timeout: 10000 })
  await workbench.waitFor()
  assert.equal(await page.getByTestId('mode-tab-manual').count(), 0, '旧图纸与绘图页入口已下线')
  assert.equal(await page.getByTestId('start-hand-drawing').count(), 0, '不再提供手动绘图入口')
  assert.equal(await page.getByRole('button', { name: '恢复演示示例', exact: true }).count(), 0, '不再提供恢复演示入口')
  assert.deepEqual(await mainNav.getByRole('link').allTextContents(), ['产品库', '项目工作台', '空间编辑', '产品画布', '提案册', '全案清单'])
  const spaceLink = mainNav.getByRole('link', { name: '空间编辑', exact: true })
  const openSpaceFromOverview = async () => {
    await spaceLink.click()
    await page.getByTestId('space-edit-guard-confirm').click()
    await page.getByTestId('overview-open-canvas-edit').click()
    await page.getByTestId('decision-skip').click()
  }
  await openSpaceFromOverview()
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  assert.equal(await spaceLink.getAttribute('aria-current'), 'page')
  const topbar = page.getByTestId('workspace-topbar')
  assert.equal(await page.getByTestId('workspace-topbar-context').count(), 0, '顶栏不再显示项目/楼层上下文')
  assert.equal(await topbar.getByRole('button', { name: /查看空间模板/ }).count(), 0, '顶栏不再提供空间模板入口')
  for (const width of [1440, 1280, 390]) {
    await page.setViewportSize({ width, height: 960 })
    const bar = await topbar.boundingBox()
    const links = await mainNav.getByRole('link').evaluateAll(elements => elements.map(element => {
      const { left, right } = element.getBoundingClientRect()
      return { left, right }
    }))
    assert.equal(links.length, 6)
    assert.ok(links.every(link => link.left >= bar.x && link.right <= bar.x + bar.width), `navigation fits in topbar at ${width}px`)
    if (width >= 1280) {
      const canvas = await page.locator('.review-canvas-panel').boundingBox()
      const roomPanel = await page.locator('.review-rooms').boundingBox()
      assert.equal(Math.round(canvas.y), Math.round(bar.y + bar.height))
      assert.equal(Math.round(roomPanel.y), Math.round(bar.y + bar.height))
    } else {
      const sidebar = page.getByRole('button', { name: '项目侧栏', exact: true })
      assert.equal(await sidebar.getAttribute('aria-expanded'), 'false')
      await sidebar.click()
      assert.equal(await sidebar.getAttribute('aria-expanded'), 'true')
      await sidebar.click()
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  await workbenchLink.click()
  await workbench.waitFor()
  assert.equal(await workbenchLink.getAttribute('aria-current'), 'page')
  await page.goto(baseUrl + '/workspace/project-bench?view=overview&floorId=OFFICE-PROJECT-001', { waitUntil: 'networkidle' })
  await workbench.waitFor()
  const overviewRecognize = page.getByTestId('overview-recognize-drawing')
  assert.equal(await overviewRecognize.count(), 0, '未上传图纸时总览识别按钮隐藏')
  await page.getByLabel('上传一张办公图纸', { exact: true }).setInputFiles({
    name: reviewFloorAnalysis.sourceName,
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64'),
  })
  const overviewUploadEntry = page.getByTestId('floor-drawing-upload-entry')
  await overviewUploadEntry.locator('[data-testid="floor-drawing-upload-background"]').waitFor()
  assert.equal(await overviewUploadEntry.getAttribute('data-drawing-name'), reviewFloorAnalysis.sourceName, '上传图片后按钮以当前图纸图片作为背景')
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="overview-recognize-drawing"]')
    return button && !button.disabled
  })
  const zoneCanvasSaved = page.waitForRequest(request => request.method() === 'PUT'
    && request.url().endsWith('/api/v1/office/projects/OFFICE-PROJECT-001/canvas/cart-transaction')
    && request.postDataJSON().canvas.objects?.some(object => object.kind === 'zone'))
  await overviewRecognize.click()
  await zoneCanvasSaved
  await page.waitForFunction(() => {
    const store = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('office')
    return store.zones.length === 2
  })
  await openSpaceFromOverview()
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await page.locator('[data-review-space-id]').first().waitFor()
  const enterLayout = page.getByTestId('enter-room')
  await confirmAllReviews(page)
  assert.equal(await enterLayout.isEnabled(), true)
  await enterLayout.click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('view') === 'products')
  const designSidebar = page.getByTestId('design-workflow-sidebar')
  await designSidebar.waitFor()
  const designResizer = designSidebar.getByRole('separator', { name: '拖动调整侧边栏宽度' })
  await designResizer.waitFor()
  const designWidth = Number(await designResizer.getAttribute('aria-valuenow'))
  await designResizer.focus()
  await designResizer.press('ArrowLeft')
  assert.equal(Number(await designResizer.getAttribute('aria-valuenow')), designWidth + 16, '空间编辑右栏复用同一键盘调宽逻辑')
  await designResizer.press('ArrowRight')
  assert.equal(Number(await designResizer.getAttribute('aria-valuenow')), designWidth)
  const exitRoom = page.getByTestId('exit-room')
  await exitRoom.waitFor()
  assert.equal(await page.getByRole('button', { name: '返回空间总览', exact: true }).count(), 0, '旧空间标题栏返回入口已统一为工具栏退出房间')
  assert.equal(await spaceLink.getAttribute('aria-current'), 'page')
  assert.equal(await topbar.getByRole('button', { name: /查看空间模板/ }).count(), 0, '进入排版后顶栏仍不提供空间模板入口')
  await productsLink.click()
  await heading('商品库')
  assert.equal(await page.getByTestId('workspace-topbar-context').count(), 0)
  await spaceLink.click()
  await page.getByRole('img', { name: '空间核对画布', exact: true }).waitFor()
  await enterLayout.waitFor()
  await enterLayout.click()
  await page.waitForURL(url => url.pathname === '/canvas' && url.searchParams.get('view') === 'products')
  const manualLayoutTab = page.getByTestId('tab-product-selection')
  await manualLayoutTab.click()
  assert.equal(await manualLayoutTab.getAttribute('aria-selected'), 'true')
  assert.equal(await spaceLink.getAttribute('aria-current'), 'page')

  staffCanEditLocalProducts = true
  await productsLink.click()
  const localProductsLink = page.getByRole('link', { name: '管理本地商品', exact: true })
  await localProductsLink.waitFor()
  assert.equal(await localProductsLink.getAttribute('href'), '/products/local')
  assert.equal(await page.getByRole('link', { name: '去 RSDP 管理商品', exact: true }).count(), 0)
  assert.equal(await page.getByRole('link', { name: '手工录入' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: '批量导入' }).count(), 0)

  await localProductsLink.click()
  await heading('本地商品')
  const localSearch = page.getByRole('searchbox', { name: '搜索商品', exact: true })
  // 等待首次列表加载完成，避免把挂载请求算成 IME 回车触发的请求。
  const localList = page.getByRole('region', { name: '本地商品列表', exact: true })
  await localList.waitFor()
  await localList.getByRole('status').waitFor({ state: 'hidden' })
  const localRequestsBeforeIme = localListRequests
  await localSearch.evaluate(element => {
    element.value = '本地'
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
  })
  await page.waitForTimeout(250)
  assert.equal(localListRequests, localRequestsBeforeIme, '本地管理页 IME 选字回车不得提交')
  await localSearch.fill('')
  const localListRequestsBeforeTyping = localListRequests
  await localSearch.pressSequentially('本地', { delay: 20 })
  await page.waitForTimeout(400)
  assert.equal(localListRequests, localListRequestsBeforeTyping, '本地商品输入未完成时不得刷新列表')
  await localSearch.pressSequentially('样品', { delay: 20 })
  await page.waitForTimeout(400)
  assert.equal(localListRequests, localListRequestsBeforeTyping, '本地商品输入完成但未提交时不得刷新列表')
  const localSuggestion = page.getByRole('listbox').getByRole('button', { name: localProduct.name, exact: true })
  await localSuggestion.waitFor()
  await localSuggestion.click()
  await page.waitForTimeout(250)
  assert.equal(localListRequests, localListRequestsBeforeTyping + 1, '选择联想词后只提交一次搜索')
  assert.equal(await page.getByRole('listbox').count(), 0, '本地商品选择联想词后下拉框应关闭')

  // 翻页和失败重试沿用已提交关键词，不读取尚未提交的草稿。
  localListHasMore = true
  await localSearch.fill(localProduct.name)
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/office/local-products'
      && new URL(response.url()).searchParams.get('search') === localProduct.name),
    localSearch.press('Enter'),
  ])
  await localSearch.fill('DRAFT')
  const secondLocalPage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/office/local-products'
    && new URL(response.url()).searchParams.get('page') === '2')
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await secondLocalPage
  assert.deepEqual(localListQueries.at(-1), { page: 2, search: localProduct.name })
  failLocalList = true
  await page.getByRole('button', { name: '上一页', exact: true }).click()
  await page.getByRole('button', { name: '重新加载', exact: true }).waitFor()
  failLocalList = false
  const retryLocalPage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/office/local-products'
    && new URL(response.url()).searchParams.get('page') === '1' && response.status() === 200)
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await retryLocalPage
  assert.deepEqual(localListQueries.at(-1), { page: 1, search: localProduct.name })
  localListHasMore = false

  // 厂内编码联想词与列表使用同一匹配范围。
  await localSearch.fill('FC-LOC')
  const codeSuggestion = page.getByRole('listbox').getByRole('button', { name: localProduct.factoryCode, exact: true })
  await codeSuggestion.waitFor()
  const codeSearch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/office/local-products'
    && new URL(response.url()).searchParams.get('search') === localProduct.factoryCode)
  await codeSuggestion.click()
  await codeSearch
  await page.getByRole('link', { name: new RegExp(localProduct.name) }).first().waitFor()
  assert.deepEqual(localListQueries.at(-1), { page: 1, search: localProduct.factoryCode })

  const currentLocalProduct = localList.getByRole('link', { name: new RegExp(localProduct.name) })
  // 详情跳转的编辑入口和导入记录的导入入口都会重新挂载列表组件。
  localListHasMore = true
  await localList.getByRole('button', { name: '已下架（1）', exact: true }).click()
  await localList.getByRole('button', { name: '下一页', exact: true }).click()
  await localList.getByText('第 2 页', { exact: true }).waitFor()
  await currentLocalProduct.click()
  await page.getByRole('link', { name: '编辑商品', exact: true }).click()
  await heading('编辑商品')
  await page.getByRole('button', { name: '返回列表', exact: true }).click()
  async function assertRestoredLocalQuery() {
    await localList.getByText('第 2 页', { exact: true }).waitFor()
    assert.equal(await localSearch.inputValue(), localProduct.factoryCode)
    await localList.getByRole('button', { name: '批量上架', exact: true }).waitFor()
    assert.deepEqual(localListQueries.at(-1), { page: 2, search: localProduct.factoryCode })
  }
  await assertRestoredLocalQuery()
  await openImportRecords()
  await heading('导入记录')
  await page.getByRole('link', { name: '导入 Excel', exact: true }).click()
  await heading('Excel 商品导入')
  await page.getByRole('button', { name: '返回列表', exact: true }).click()
  await assertRestoredLocalQuery()
  localListHasMore = false
  await localList.getByRole('button', { name: '上架（1）', exact: true }).click()
  await currentLocalProduct.waitFor()

  await openImportRecords()
  await heading('导入记录')
  refreshedLocalName = `${localProduct.name} 已更新`
  await page.goBack()
  await localList.getByRole('link', { name: new RegExp(refreshedLocalName) }).waitFor()
  assert.equal(await localSearch.inputValue(), localProduct.factoryCode)
  assert.deepEqual(localListQueries.at(-1), { page: 1, search: localProduct.factoryCode })

  // 普通 HTTP 与业务 401 均应在身份核对等待期间清理同账号缓存。
  for (const status of [401, 200]) {
    await openImportRecords()
    await heading('导入记录')
    let releaseList, releaseSessionCheck
    localListDenial = {
      status,
      response: new Promise(resolve => { releaseList = resolve }),
      sessionCheck: new Promise(resolve => { releaseSessionCheck = resolve }),
    }
    await page.goBack()
    await currentLocalProduct.waitFor()
    await localList.getByRole('button', { name: '上架（1）', exact: true }).waitFor()
    releaseList()
    const listAlert = localList.getByRole('alert')
    await listAlert.getByText('正在确认登录状态，请稍候。', { exact: true }).waitFor()
    assert.equal(await currentLocalProduct.count(), 0, '身份核对期间撤下旧商品')
    assert.equal(await page.getByRole('button', { name: '新增商品', exact: true }).count(), 0)
    assert.equal(await localList.getByRole('button', { name: '上架（0）', exact: true }).count(), 1)
    assert.equal(await listAlert.getByRole('button', { name: '重新加载' }).isDisabled(), true)
    releaseSessionCheck()
    await listAlert.getByText('登录状态暂时无法确认，请刷新重试或重新登录。', { exact: true }).waitFor()
    await listAlert.getByRole('button', { name: '重新加载' }).click()
    await currentLocalProduct.waitFor()
  }

  await openImportRecords()
  await heading('导入记录')
  currentUserId = 'MOCK-USER-B'
  await page.goBack()
  await localList.getByText('当前商品库暂无本地商品', { exact: true }).waitFor()
  assert.equal(await localList.getByRole('link', { name: new RegExp(localProduct.name) }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '新增商品', exact: true }).count(), 0)
  assert.equal(await localSearch.inputValue(), '')
  currentUserId = 'MOCK-USER'
  refreshedLocalName = ''

  await openImportRecords()
  await heading('导入记录')
  await page.getByText(localImport.fileName, { exact: true }).waitFor()
  await page.getByText('3.00 MB', { exact: true }).waitFor()
  await page.getByRole('button', { name: '查看商品', exact: true }).click()
  assert.equal(await page.getByRole('link', { name: localProduct.name, exact: true }).getAttribute('href'), `/products/local/${localProduct.id}`)
  assert.equal(historicalImportRequests, 0, '当前 Office 记录不需要读取早期批次接口')
  await page.getByRole('searchbox', { name: '搜索 Excel 文件名' }).fill('无匹配')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await heading('没有匹配的导入记录')
  await page.getByRole('button', { name: '清空搜索', exact: true }).click()
  await page.getByText(localImport.fileName, { exact: true }).waitFor()
  await page.getByText('早期导入记录', { exact: true }).click()
  await page.getByRole('button', { name: '查看批次' }).click()
  await page.getByText(/商品名称不能为空/).waitFor()
  assert.equal(await page.getByRole('link', { name: '去 RSDP 导入' }).count(), 0)
  await page.getByRole('link', { name: '导入 Excel', exact: true }).click()
  await heading('Excel 商品导入')
  assert.equal(new URL(page.url()).searchParams.get('view'), 'import')
  const capacityGauge = page.getByRole('progressbar', { name: '本地商品录入占用率' })
  await capacityGauge.waitFor()
  assert.equal(await capacityGauge.getAttribute('aria-valuenow'), '4999')
  assert.equal(await capacityGauge.getAttribute('aria-valuemax'), '5000')
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '额度验证.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  await page.getByText('超出剩余名额 1 件，请减少本次选择。', { exact: true }).waitFor()
  const confirmWorkbook = page.getByRole('button', { name: /^确认(?:资料并)?导入$/ })
  assert.equal(await confirmWorkbook.isDisabled(), true)
  assert.equal(capacitySaves.length, 0)
  await page.getByRole('checkbox', { name: '选择 LIMIT-2' }).uncheck()
  await page.getByText('本次已选 1 件 · 导入后预计 100%', { exact: true }).waitFor()
  await confirmWorkbook.click()
  await page.getByText('已导入 1 件商品', { exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="本地商品录入占用率"][role="progressbar"]')?.getAttribute('aria-valuenow') === '5000')
  assert.deepEqual(capacitySaves.map(products => products.map(product => product.factoryModel)), [['LIMIT-1']])
  assert.equal('referencePrice' in capacitySaves[0][0].variants[0], false)
  assert.equal('factoryPrice' in capacitySaves[0][0].variants[0], false)
  await page.getByRole('checkbox', { name: '选择 LIMIT-2' }).check()
  assert.equal(await confirmWorkbook.isDisabled(), true)
  supplierCapacityPreview = true
  localCapacityUsed = 4999
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '供应商额度验证.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  await page.getByRole('radio', { name: '单一品类导入' }).check()
  await page.getByRole('checkbox', { name: '选择 LIMIT-1' }).check()
  await page.getByRole('checkbox', { name: '选择 LIMIT-2' }).check()
  await page.getByText('超出剩余名额 1 件，请减少本次选择。', { exact: true }).waitFor()
  assert.equal(await confirmWorkbook.isDisabled(), true)
  await page.getByRole('checkbox', { name: '选择 LIMIT-2' }).uncheck()
  await page.getByText('本次已选 1 件 · 导入后预计 100%', { exact: true }).waitFor()
  assert.equal(await confirmWorkbook.isEnabled(), true)
  await page.getByText('用途不明确的价格列默认留空，可以直接导入商品。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '选择价格列' }).click()
  await page.getByRole('group', { name: '确认表头和字段' }).waitFor()
  await page.getByRole('button', { name: '返回商品预览' }).click()
  assert.equal(await page.getByRole('checkbox', { name: '选择 LIMIT-1' }).isChecked(), true)
  await confirmWorkbook.click()
  await page.getByText('已导入 1 件商品', { exact: true }).waitFor()
  assert.equal(capacitySaves.length, 2)
  assert.equal('referencePrice' in capacitySaves[1][0].variants[0], false)
  assert.equal(capacitySaves[1][0].variants[0].material, '中密度纤维板、钢板', '最终确认保存后台自动补充的材质')

  localCapacityUsed = 4998
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '材质缺失.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  const materialDetails = page.locator('#import-product-detail')
  await materialDetails.getByText('待补充材质', { exact: true }).waitFor()
  assert.equal(await materialDetails.getByText('资料齐全', { exact: true }).count(), 0)
  const beforeAutomaticMaterials = materialSuggestionRequests.length
  await page.getByRole('radio', { name: '单一品类导入' }).check()
  await page.getByText('已处理 2 个规格：2 个已补充，0 个未能识别，0 个失败。', { exact: true }).waitFor()
  assert.equal(materialSuggestionRequests.length - beforeAutomaticMaterials, 2, '品类已确定后自动识别并填入材质，无需额外点击')
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '中密度纤维板、钢板')
  await materialDetails.getByText('AI 原文提取', { exact: true }).waitFor()
  await materialDetails.getByText('资料齐全', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^AI 建议/ }).count(), 0)
  for (const name of ['AI 识别当前商品材质', 'Qwen 核对材质', '采用材质建议', '一键采用', '一键补充材质']) {
    assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0, '移除建议筛选和采用入口')
  }
  await materialDetails.screenshot({ path: '/tmp/rsdp-material-auto-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await materialDetails.getByLabel('材质', { exact: true }).scrollIntoViewIfNeeded()
  await materialDetails.screenshot({ path: '/tmp/rsdp-material-auto-mobile.png' })
  await page.setViewportSize({ width: 1440, height: 960 })
  assert.equal(materialSuggestionRequests.at(-1).description, '')
  await page.getByRole('button', { name: '核对 LIMIT-2', exact: true }).click()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '中密度纤维板、钢板', '其他商品也自动补充')
  await page.getByRole('button', { name: '核对 LIMIT-1', exact: true }).click()
  failMaterialSuggestion = true
  await materialDetails.getByLabel('材质', { exact: true }).fill('')
  await materialDetails.getByLabel('商品名称', { exact: true }).fill('额度验证 LIMIT-1 修订')
  await materialDetails.getByRole('alert').waitFor()
  await materialDetails.getByText('待补充材质', { exact: true }).waitFor()
  await page.getByRole('button', { name: '核对 LIMIT-2', exact: true }).click()
  assert.equal(await materialDetails.getByRole('alert').count(), 0, '识别失败反馈不串到其他商品')
  await page.getByRole('button', { name: '核对 LIMIT-1', exact: true }).click()
  failMaterialSuggestion = false
  await page.getByRole('button', { name: '重试未完成材质', exact: true }).click()
  await materialDetails.getByText('资料齐全', { exact: true }).waitFor()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '中密度纤维板、钢板', '重试成功后直接填入')
  assert.equal(await materialDetails.getByText('待补充材质', { exact: true }).count(), 0)

  materialBatchPreview = true
  localCapacityUsed = 4000
  const beforeMaterialBatch = materialSuggestionRequests.length
  materialBatchResponseGate = new Promise(resolve => { releaseMaterialBatchResponses = resolve })
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '批量材质12件.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  const previewSearch = page.getByRole('searchbox', { name: '搜索预览商品', exact: true })
  await previewSearch.fill('BULK-4')
  assert.equal(materialSuggestionRequests.length, beforeMaterialBatch, '品类尚未识别时不发材质请求')
  assert.equal(await page.getByRole('button', { name: '一键识别全部缺材质商品', exact: true }).count(), 0)
  await page.getByRole('radio', { name: '混合品类导入' }).check()
  await page.getByRole('checkbox', { name: '测试字典项 · CODE-1', exact: true }).check()
  await page.getByRole('checkbox', { name: '其他测试品类 · CODE-2', exact: true }).check()
  await page.getByRole('button', { name: 'Qwen 识别品类', exact: true }).click()
  const materialBatch = page.locator('section[aria-labelledby="import-products-heading"]')
  await materialBatch.getByText(/正在后台核对材质/).waitFor()
  assert.equal(classificationEvents[0], 'category', '品类识别先于材质识别')
  assert.equal(await previewSearch.isEnabled(), true, '材质识别在后台进行，不锁定资料核对')
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).isEnabled(), true)
  await materialDetails.getByLabel('材质', { exact: true }).fill('人工核实材质')
  releaseMaterialBatchResponses()
  materialBatchResponseGate = null
  await materialBatch.getByText('已处理 10 个规格：8 个已补充，1 个未能识别，1 个失败。', { exact: true }).waitFor()
  assert.equal(await page.getByRole('region', { name: '资料统一核对', exact: true }).count(), 0)
  assert.equal(await page.getByRole('table', { name: '材质建议确认清单', exact: true }).count(), 0)
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '人工核实材质')
  await previewSearch.fill('')
  await page.getByRole('button', { name: '待核对 3', exact: true }).click()
  assert.equal(await materialBatch.getByRole('button', { name: /^核对 BULK-/ }).count(), 3, '未知和失败的缺材质商品集中在待核对')
  assert.equal(await materialBatch.getByRole('button', { name: '核对 BULK-2', exact: true }).count(), 1)
  assert.equal(await materialBatch.getByRole('button', { name: '核对 BULK-3', exact: true }).count(), 1)
  await page.getByRole('button', { name: '可导入 9', exact: true }).click()
  assert.equal(await materialBatch.getByRole('button', { name: '核对 BULK-3', exact: true }).count(), 0, '缺材质商品不计入可导入')
  await page.getByRole('button', { name: '全部 12', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /^AI 建议/ }).count(), 0)
  await previewSearch.fill('BULK-5')
  await page.getByRole('button', { name: '核对 BULK-5', exact: true }).click()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '金属')
  await materialDetails.getByText('待核对材质', { exact: true }).waitFor()
  assert.equal(await materialDetails.getByText('资料齐全', { exact: true }).count(), 0, '有值但只能确认部分材质时仍待核对')
  await materialDetails.getByLabel('材质', { exact: true }).fill('人工核实台面和金属支架')
  await previewSearch.fill('BULK-8')
  await page.getByRole('button', { name: '核对 BULK-8', exact: true }).click()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '玻璃、金属')
  await materialDetails.getByText('AI 图片识别', { exact: true }).waitFor()
  await materialDetails.getByText('资料齐全', { exact: true }).waitFor()
  assert.equal(await materialDetails.getByText('待核对材质', { exact: true }).count(), 0, '原表未写材质时，高置信度且组成完整的 AI 图片识别可进入可导入')
  for (const model of ['BULK-7', 'BULK-12']) {
    await previewSearch.fill(model)
    await page.getByRole('button', { name: '核对 ' + model, exact: true }).click()
    assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '中密度纤维板、钢板', '后台自动补充整份文件，包含未查看和后续页商品')
  }
  await previewSearch.fill('')
  const firstBatchRequests = materialSuggestionRequests.slice(beforeMaterialBatch)
  assert.equal(firstBatchRequests.length, 10)
  assert.equal(firstBatchRequests.find(product => product.factoryModel === 'BULK-7').description, 'MDF台面、钢板支架', '说明初步提取到部分材质后仍核对完整组成')
  assert.ok(firstBatchRequests.every(product => product.categoryCode === 'CODE-1' && product.variantName === '标准' && product.sizeText === '1200x600x750'), '每个请求携带当前规格上下文')
  assert.equal(firstBatchRequests.some(product => ['BULK-1', 'BULK-4'].includes(product.factoryModel)), false, '已有材质及处理前手工填写项均不调用模型')
  await page.getByRole('button', { name: '重试未完成材质', exact: true }).click()
  await materialBatch.getByText('已处理 2 个规格：1 个已补充，1 个未能识别，0 个失败。', { exact: true }).waitFor()
  assert.deepEqual(materialSuggestionRequests.slice(beforeMaterialBatch + 10).map(product => product.factoryModel).sort(), ['BULK-2', 'BULK-3'])
  await page.getByRole('button', { name: '待核对 1', exact: true }).click()
  assert.equal(await materialBatch.getByRole('button', { name: '核对 BULK-3', exact: true }).count(), 1)
  assert.equal(await materialBatch.getByRole('button', { name: /统一采用材质建议/ }).count(), 0, '材质不再要求额外一次统一确认')
  await page.getByRole('button', { name: '全部 12', exact: true }).click()
  await previewSearch.fill('BULK-6')
  await page.getByRole('button', { name: '核对 BULK-6', exact: true }).click()
  materialBatchResponseGate = new Promise(resolve => { releaseMaterialBatchResponses = resolve })
  const lateMaterialRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/excel-product-material-suggestion')
    && request.postDataJSON().factoryModel === 'BULK-6')
  await materialDetails.getByLabel('材质', { exact: true }).fill('')
  await materialDetails.getByLabel('商品名称', { exact: true }).fill('批量材质商品 6 修订')
  await lateMaterialRequest
  await materialDetails.getByLabel('材质', { exact: true }).fill('手工填写优先')
  releaseMaterialBatchResponses()
  materialBatchResponseGate = null
  await materialDetails.getByText('当前商品材质已填写，已保留现有内容。', { exact: true }).waitFor()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '手工填写优先', '迟到的异步结果不覆盖正在核对时的手工填写')
  assert.equal(capacitySaves.length, 2, '自动补充只修改预览，最终确认后才保存商品')
  assert.equal(await materialBatch.getByRole('button', { name: '一键补充材质', exact: true }).count(), 0)
  await previewSearch.fill('BULK-3')
  await page.getByRole('button', { name: '核对 BULK-3', exact: true }).click()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '', '未能识别项保留空白')
  await materialDetails.getByText('待补充材质', { exact: true }).waitFor()
  await previewSearch.fill('')
  await page.getByRole('button', { name: '待核对 1', exact: true }).click()
  await page.getByRole('checkbox', { name: '选择 BULK-3', exact: true }).check()
  assert.equal(await page.getByRole('button', { name: '确认资料并导入', exact: true }).isDisabled(), true, '勾选缺材质商品仍不能导入')
  await materialDetails.getByLabel('材质', { exact: true }).fill('人工补充实木材质')
  await page.getByRole('button', { name: '待核对 0', exact: true }).waitFor()
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).inputValue(), '人工补充实木材质', '输入时保留详情供完整填写')
  await materialDetails.getByLabel('材质', { exact: true }).blur()
  await page.getByText('没有符合当前条件的商品。', { exact: true }).waitFor()
  assert.equal(await materialDetails.count(), 0, '补齐材质并离开字段后移出待核对并清空旧详情')
  await page.getByRole('button', { name: '全部 12', exact: true }).click()
  await page.getByRole('button', { name: '选取可导入项', exact: true }).click()
  await page.getByRole('button', { name: '确认资料并导入', exact: true }).click()
  await page.getByText('已导入 12 件商品', { exact: true }).waitFor()
  const unifiedProducts = capacitySaves.at(-1)
  assert.equal(unifiedProducts.length, 12)
  for (const [model, material] of [['BULK-1', '钢板'], ['BULK-2', '中密度纤维板、钢板'], ['BULK-3', '人工补充实木材质'], ['BULK-4', '人工核实材质'], ['BULK-5', '人工核实台面和金属支架'], ['BULK-6', '手工填写优先'], ['BULK-8', '玻璃、金属']]) {
    assert.equal(unifiedProducts.find(product => product.factoryModel === model).variants[0].material || undefined, material || undefined)
  }
  assert.equal(unifiedProducts.some(product => product.variants.some(variant => 'materialAttemptKey' in variant || 'materialSuggestion' in variant || 'materialOrigin' in variant)), false)

  materialBatchPreview = false

  variantMaterialPreview = true
  const beforeVariants = materialSuggestionRequests.length
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '多规格材质.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  await page.getByRole('radio', { name: '单一品类导入' }).check()
  await materialBatch.getByText('已处理 4 个规格：4 个已补充，0 个未能识别，0 个失败。', { exact: true }).waitFor()
  const variantRequests = materialSuggestionRequests.slice(beforeVariants)
  assert.deepEqual(variantRequests.filter(product => product.factoryModel === 'WITH-ROW-IMAGES').map(product => [product.variantName, product.imageKey]), [['网布款', 'ROW-A'], ['皮款', 'ROW-B']], '多规格按各自原表行绑定图片')
  assert.ok(variantRequests.filter(product => product.factoryModel === 'WITHOUT-ROW-IMAGES').every(product => product.imageKey === null), '缺少行级绑定时不借用同款首图推断所有规格')
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).nth(0).inputValue(), '网布')
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).nth(1).inputValue(), 'PU合成革')
  const requestsBeforeManualClear = materialSuggestionRequests.length
  await materialDetails.getByLabel('材质', { exact: true }).nth(0).fill('')
  await page.waitForTimeout(150)
  assert.equal(await materialDetails.getByLabel('材质', { exact: true }).nth(0).inputValue(), '')
  assert.equal(materialSuggestionRequests.length, requestsBeforeManualClear, '手工清空材质保留待补充，不立即自动填回')
  variantMaterialPreview = false

  // 跨模板/供应商预览批量排除重复商品，已有型号不占最后一个新增名额。
  for (const supplier of [false, true]) {
    supplierCapacityPreview = supplier
    existingPreviewModels = ['LIMIT-1']
    localCapacityUsed = 4999
    await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '批量跳过.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
    await page.getByText('已跳过 1 件已有型号商品 · 查看型号', { exact: true }).waitFor()
    assert.equal(await page.getByRole('checkbox', { name: '选择 LIMIT-1' }).count(), 0)
    if (supplier) {
      await page.getByRole('radio', { name: '单一品类导入' }).check()
      await page.getByRole('checkbox', { name: '选择 LIMIT-2' }).check()
    }
    await page.getByText('本次已选 1 件 · 导入后预计 100%', { exact: true }).waitFor()
    assert.equal(await confirmWorkbook.isEnabled(), true)
    await confirmWorkbook.click()
    await page.getByText('已导入 1 件商品，已跳过 1 件已有型号商品', { exact: true }).waitFor()
    if (!supplier) {
      await page.getByRole('button', { name: 'Excel 导入', exact: true }).click()
    }
  }
  assert.deepEqual(capacitySaves.slice(-2).map(products => products.map(product => product.factoryModel)), [['LIMIT-2'], ['LIMIT-2']])

  for (const supplier of [false, true]) {
    supplierCapacityPreview = supplier
    existingPreviewModels = ['LIMIT-1', 'LIMIT-2']
    await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '全部重复.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
    await page.getByText('此文件中的商品型号均已存在，无需重复导入。', { exact: true }).waitFor()
    assert.equal(await confirmWorkbook.count(), 0)
  }

  supplierCapacityPreview = false
  existingPreviewModels = []
  localCapacityUsed = 4998
  lateDuplicateModel = 'LIMIT-1'
  await page.getByLabel('选择 Excel 文件').setInputFiles({ name: '预览后并发重复.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock') })
  await confirmWorkbook.click()
  await page.getByText('已导入 1 件商品，已跳过 1 件已有型号商品', { exact: true }).waitFor()
  lateDuplicateModel = null

  for (const route of ['audit', 'manual', 'import']) {
    await page.goto(`${baseUrl}/products/${route}`, { waitUntil: 'networkidle' })
    await page.waitForURL('**/products')
    await heading('商品库')
  }
  assert.equal(legacyAuditDetailRequests, 0)
  assert.equal(importRequests, 0)

  includeLocalFixture = false
  listMode = 'error'
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await heading('商品暂时无法加载')
  assert.equal(await page.getByRole('button', { name: '导入商品', exact: true }).count(), 0)
  assert.match(await page.locator('[aria-live="polite"]').first().innerText(), /商品总数 —/)
  const details = page.locator('details').first()
  assert.equal(await details.getAttribute('open'), null)
  listMode = 'empty'
  await page.getByRole('button', { name: '重新加载' }).click()
  await heading('商品库还是空的')
  assert.match(await page.locator('[aria-live="polite"]').first().innerText(), /商品总数 0/)

  listMode = 'success'
  await page.getByRole('button', { name: '刷新商品列表' }).click()
  await page.getByRole('link', { name: '查看人体工学椅 1详情' }).first().waitFor()
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Overflow at ${width}px`)
  }
  await catalogFavorites.waitFor()
  assert.equal(await page.getByRole('button', { name: '收藏夹', exact: true }).count(), 0, '窄屏收藏夹直接展示，不再使用折叠按钮')
  assert.equal(await page.getByRole('button', { name: '项目侧栏', exact: true }).count(), 0, '产品库不显示项目侧栏入口')
  assert.equal(await page.getByRole('link', { name: '导入记录', exact: true }).count(), 0, '产品库不提供工作树侧栏入口')
  await openImportRecords()
  await heading('导入记录')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

  await page.setViewportSize({ width: 1440, height: 960 })
  assert.equal(await page.getByRole('link', { name: '商品管理', exact: true }).count(), 0)
  currentRole = 'ADMIN'
  await page.reload()
  await page.getByRole('link', { name: '商品管理', exact: true }).waitFor()
  assert.equal(await page.getByRole('link', { name: '商品管理', exact: true }).count(), 1, '管理员侧栏保留商品管理入口')
  await page.goto(`${baseUrl}/products/admin`, { waitUntil: 'networkidle' })
  await heading('商品管理')
  await page.getByRole('link', { name: new RegExp(localProduct.name) }).waitFor()
  const workspaceSelect = page.getByRole('combobox', { name: '工作区' })
  await workspaceSelect.selectOption('WS-B')
  await page.getByText('当前工作区暂无本地商品。').waitFor()
  await workspaceSelect.selectOption('WS-A')
  await page.getByRole('link', { name: '导入批次', exact: true }).click()
  await page.getByRole('link', { name: '查看批次', exact: true }).click()
  await page.getByText('批次 1 · RSDP 已接收 · 审核单 review-1').waitFor()
  await page.getByRole('link', { name: localProduct.name, exact: true }).click()
  await heading(localProduct.name)
  assert.equal(await page.getByTestId('catalog-product-dimensions').innerText(), '1200 × 600 × 450 mm')
  await page.getByRole('button', { name: `放大${localProduct.name}图片` }).waitFor()
  assert.equal(await page.getByRole('link', { name: '编辑商品', exact: true }).count(), 0)
  await page.getByRole('link', { name: '返回商品管理', exact: true }).click()
  await page.getByRole('region', { name: '导入批次详情' }).getByText('审核单 review-1', { exact: false }).waitFor()
  await page.setViewportSize({ width: 390, height: 900 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('link', { name: '产品库', exact: true }).click()
  await heading('商品库')
  const adminLocalCard = page.getByTestId(`product-card-${localCollectionId}`)
  await adminLocalCard.getByText('¥ 1,420.50', { exact: true }).waitFor()
  await page.getByTestId(`product-card-${products[1].rspuId}`).waitFor()
  assert.equal(await page.getByTestId(`product-card-${products[0].rspuId}`).count(), 0)
  assert.match(await adminLocalCard.innerText(), /¥/)
  await adminLocalCard.getByRole('link').click()
  await heading(localProduct.name)
  await page.getByRole('button', { name: `放大${localProduct.name}图片` }).waitFor()
  assert.equal(await page.getByRole('link', { name: '编辑商品', exact: true }).count(), 0)
  assert.deepEqual(pageErrors, [])
  console.log('Workflow E2E passed: navigation, context, filters, pagination, read-only details, legacy redirects, history, retry, empty/error states and responsive layouts.')
} finally {
  await browser.close()
}
