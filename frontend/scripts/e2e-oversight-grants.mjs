import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 仅拦截 API，确保两种工作区都不再读取或修改旧监管授权。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let workspaceType = 'DEALER'
  const grantRequests = []
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'boss', username: 'dealer', displayName: '主号', role: 'DEALER', workspaceType },
  } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/v1/office/workspace/me') return respond({ workspaceId: 'A', name: '华南工作区', workspaceType })
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true })
    if (path === '/api/v1/office/workspace/pricing') return respond({ workspaceId: 'A', coefficient: 1.2, pricingMode: 'COEFFICIENT', version: 1 })
    if (path === '/api/v1/office/workspace/oversight-grants') grantRequests.push(request.method())
    return respond([])
  })
  for (workspaceType of ['DEALER', 'FACTORY']) {
    await page.goto(baseUrl + '/workspace/users', { waitUntil: 'networkidle' })
    await page.getByRole('switch', { name: '公共库' }).waitFor()
    assert.equal(await page.getByRole('textbox', { name: '经销区系数' }).count(), workspaceType === 'DEALER' ? 1 : 0)
    assert.doesNotMatch(await page.locator('main').innerText(), /监管授权|业务监管|财务监管/)
  }
  assert.deepEqual(grantRequests, [])
  assert.deepEqual(errors, [])
  console.log('经销商和工厂工作区均无监管授权入口或请求，原公共库与系数入口正常（模拟 API）')
} finally {
  await browser.close()
}
