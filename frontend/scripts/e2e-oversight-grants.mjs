import assert from 'node:assert/strict'
import { chromium } from 'playwright'

// 仅拦截 API，回归主号自主授权、并发冲突恢复和工厂隔离。
const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  let workspaceType = 'DEALER'
  let grants = { workspaceId: 'A', businessEnabled: false, financeEnabled: false, version: 0 }
  const writes = []
  let reads = 0
  await context.route('**/api/auth/me', route => route.fulfill({ json: {
    code: 200, data: { userId: 'boss', username: 'dealer', displayName: '主号', role: 'DEALER', workspaceType },
  } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = (data, code = 200, message = '成功') => route.fulfill({ json: { code, message, data } })
    if (path === '/api/v1/office/workspace/me') return respond({ workspaceId: 'A', name: '华南工作区', workspaceType })
    if (path === '/api/v1/office/workspace/shared-catalog') return respond({ workspaceEnabled: true })
    if (path === '/api/v1/office/workspace/oversight-grants') {
      if (request.method() === 'GET') {
        reads++
        return respond(grants)
      }
      const update = request.postDataJSON()
      writes.push(update)
      if (update.version !== grants.version) return respond(null, 409, '监管授权已变更，请重新加载后再确认')
      grants = { ...update, version: grants.version + 1 }
      return respond(grants)
    }
    return respond([])
  })
  await page.goto(baseUrl + '/workspace/users')
  const panel = page.getByRole('region', { name: '系统管理员监管授权' })
  const business = panel.getByLabel('业务监管')
  const finance = panel.getByLabel('财务监管')
  const save = panel.getByRole('button', { name: '保存监管授权' })
  const saved = panel.getByRole('status')
  await save.waitFor()
  assert.equal(await save.isDisabled(), true)
  assert.equal(await business.isChecked(), false)
  assert.equal(await finance.isChecked(), false)
  await business.check()
  assert.equal(writes.length, 0, '勾选后须显式保存')
  await save.click()
  await saved.waitFor()
  assert.deepEqual(writes[0], { workspaceId: 'A', businessEnabled: true, financeEnabled: false, version: 0 })
  await business.uncheck()
  await finance.check()
  await save.click()
  await saved.waitFor()
  assert.deepEqual(writes[1], { workspaceId: 'A', businessEnabled: false, financeEnabled: true, version: 1 })
  grants = { ...grants, financeEnabled: false, version: grants.version + 1 }
  await business.check()
  await save.click()
  await panel.getByRole('alert').filter({ hasText: '监管授权已变更' }).waitFor()
  assert.equal(await finance.isDisabled(), true)
  await panel.getByRole('button', { name: '重新加载授权' }).click()
  await save.waitFor()
  assert.equal(await business.isChecked(), false)
  assert.equal(await finance.isChecked(), false)
  assert.equal(await save.isDisabled(), true)
  const before = reads
  workspaceType = 'FACTORY'
  await page.reload()
  await page.getByRole('region', { name: '公共库开关' }).waitFor()
  assert.equal(await panel.count(), 0)
  assert.equal(reads, before)
  assert.deepEqual(errors, [])
  console.log('经销商独立授予和撤回监管权限、冲突重新加载、工厂入口隔离通过（模拟 API）')
} finally {
  await browser.close()
}
