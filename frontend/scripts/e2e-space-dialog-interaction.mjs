import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const baseUrl = process.env.BASE_URL || 'http://localhost:3001'
const projectId = 'OPRJ-INTERACTION'
const project = {
  projectId,
  name: '交互测试项目',
  status: 'DESIGNING',
  canManageStatus: true,
  customerRequirements: '',
  requirementsRevision: 1,
  leader: { userId: 'LEAD', username: 'lead', displayName: '项目负责人', role: 'LEADER', permissions: ['READ', 'EDIT'] },
  collaborators: [],
  floors: [{ projectId, floorId: 'OFLR-1', name: '1F', sortOrder: 0, referenceImages: [] }],
}
const initialStructure = () => ({
  projectId,
  revision: 0,
  floors: [{
    floorId: 'OFLR-1',
    floorName: '1F',
    sortOrder: 0,
    zones: [{
      zoneId: 'OSZ-1',
      name: '会议区',
      color: '#FACC15',
      sortOrder: 0,
      spaces: [{ spaceId: 'OSP-1', name: '洽谈室', sortOrder: 0, canvasZoneId: null }],
    }],
    ungroupedSpaces: [],
  }],
})
let structure = initialStructure()
let floorSeq = 0
let zoneSeq = 0
let spaceSeq = 0
const putBodies = []

function applyStructureSave(body) {
  for (const floor of body.floors) {
    if (!floor.floorId) floor.floorId = `OFLR-NEW-${++floorSeq}`
    for (const zone of floor.zones) {
      if (!zone.zoneId) zone.zoneId = `OSZ-NEW-${++zoneSeq}`
      for (const space of zone.spaces) if (!space.spaceId) space.spaceId = `OSP-NEW-${++spaceSeq}`
    }
    for (const space of floor.ungroupedSpaces) if (!space.spaceId) space.spaceId = `OSP-NEW-${++spaceSeq}`
  }
  project.floors = body.floors.map((floor, index) => ({
    projectId,
    floorId: floor.floorId,
    name: floor.floorName,
    sortOrder: index,
    referenceImages: [],
  }))
  structure = { projectId, revision: (body.revision ?? 0) + 1, floors: body.floors.map(floor => ({ ...floor })) }
  return structure
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  await context.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { userId: 'LEAD', username: 'lead', displayName: '项目负责人', role: 'DEALER' } } }))
  await context.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const respond = data => route.fulfill({ json: { code: 200, data } })
    if (path === '/api/v1/office/projects') return respond([project])
    if (path === '/api/v1/office/projects/budgets') return respond({})
    if (path === '/api/v1/office/project-activity') return respond({ items: [], nextCursor: null })
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && request.method() === 'GET') return respond(structure)
    if (path === `/api/v1/office/projects/${projectId}/space-structure` && request.method() === 'PUT') {
      const body = request.postDataJSON()
      putBodies.push(JSON.parse(JSON.stringify(body)))
      return respond(applyStructureSave(body))
    }
    if (path === `/api/v1/office/projects/${projectId}/requirements/attachments`) return respond({ attachments: [], customerRequirements: '', requirementsRevision: 1 })
    return respond(path.endsWith('/canvas') ? null : [])
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(baseUrl + '/workspace/project-bench?floorId=OFLR-1', { waitUntil: 'networkidle' })
  const sidebar = page.getByTestId('app-sidebar')
  await sidebar.getByTestId('spatial-structure-tree').waitFor()

  // 第一次进入：功能分区内的「新增空间」只允许点击按钮文字本身触发；新增行自动聚焦并全选，第一次 Enter 确认当前行，第二次 Enter 保存整个弹窗。
  await sidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  const dialog = page.getByTestId('space-structure-dialog')
  await dialog.waitFor()
  await dialog.getByLabel('编辑空间名称 会议区 1').waitFor()
  await dialog.getByLabel('编辑功能分区名称 1F 1').waitFor()

  const zoneChildren = dialog.locator('.zone-children').first()
  const zoneSpaceCount = () => zoneChildren.locator('[data-testid="draft-space"]').count()
  assert.equal(await zoneSpaceCount(), 1)
  const zoneAddSpace = zoneChildren.getByRole('button', { name: /新增空间/ })
  const [childrenBox, addSpaceBox] = await Promise.all([zoneChildren.boundingBox(), zoneAddSpace.boundingBox()])
  assert.ok(childrenBox && addSpaceBox, '新增空间按钮可见')
  assert.ok(addSpaceBox.width < childrenBox.width - 20, '新增空间按钮只占文字自身宽度')
  await page.mouse.click(childrenBox.x + childrenBox.width - 12, addSpaceBox.y + addSpaceBox.height / 2)
  assert.equal(await zoneSpaceCount(), 1, '点击新增空间按钮旁空白不新增空间')

  await zoneAddSpace.click()
  const newSpaceInput = dialog.getByLabel('编辑空间名称 会议区 2')
  await newSpaceInput.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '编辑空间名称 会议区 2')
  const spaceSelection = await newSpaceInput.evaluate(element => ({ value: element.value, start: element.selectionStart, end: element.selectionEnd }))
  assert.deepEqual(spaceSelection, { value: '新空间', start: 0, end: 3 }, '新增空间后自动聚焦并全选默认名称')
  await page.keyboard.type('洽谈室2')
  assert.equal(await newSpaceInput.inputValue(), '洽谈室2', '直接输入替换默认名称')
  const putsBeforeFirstEnter = putBodies.length
  await page.keyboard.press('Enter')
  assert.equal(await dialog.count(), 1, '第一次 Enter 只确认当前空间行，不保存整个弹窗')
  assert.equal(putBodies.length, putsBeforeFirstEnter, '第一次 Enter 不触发保存请求')
  assert.equal(await newSpaceInput.evaluate(element => element === document.activeElement), false, '第一次 Enter 后退出名称输入框')

  const addZoneButton = dialog.getByRole('button', { name: /新增功能分区/ })
  await addZoneButton.click()
  const newZoneInput = dialog.getByLabel('编辑功能分区名称 1F 2')
  await newZoneInput.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '编辑功能分区名称 1F 2')
  const zoneSelection = await newZoneInput.evaluate(element => ({ value: element.value, start: element.selectionStart, end: element.selectionEnd }))
  assert.deepEqual(zoneSelection, { value: '新功能分区', start: 0, end: 5 }, '新增功能分区后自动聚焦并全选默认名称')
  await mkdir('screenshots/space-structure', { recursive: true })
  await dialog.screenshot({ path: 'screenshots/space-structure/dialog-new-zone-focused.png' })
  await page.keyboard.type('办公区')
  assert.equal(await newZoneInput.inputValue(), '办公区', '直接输入替换默认分区名称')
  await page.keyboard.down('Enter')
  assert.equal(await dialog.count(), 1, '第一次 Enter 只确认当前功能分区行，不保存整个弹窗')
  assert.equal(putBodies.length, putsBeforeFirstEnter, '确认功能分区不触发保存请求')
  assert.equal(await newZoneInput.evaluate(element => element === document.activeElement), false, '第一次 Enter 后退出功能分区名称输入框')

  await page.keyboard.down('Enter')
  assert.equal(await dialog.getByRole('button', { name: '保存', exact: true }).isEnabled(), true, '按住 Enter 的重复事件不能提交草稿')
  assert.equal(putBodies.length, putsBeforeFirstEnter)
  await page.keyboard.up('Enter')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(putBodies.length, putsBeforeFirstEnter + 1, '第二次 Enter 保存整个弹窗')
  const savedFirst = putBodies.at(-1).floors.find(floor => floor.floorId === 'OFLR-1')
  assert.ok(savedFirst.zones.some(zone => zone.name === '办公区'), '新功能分区被保存')
  assert.ok(savedFirst.zones.find(zone => zone.name === '会议区').spaces.some(space => space.name === '洽谈室2'), '新空间被保存')

  // 再次进入：新增楼层同样自动聚焦并全选，第一次 Enter 确认当前行，第二次 Enter 保存整个弹窗。
  await sidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  await dialog.waitFor()
  await dialog.getByLabel('编辑空间名称 会议区 1').waitFor()
  await dialog.getByLabel('编辑功能分区名称 1F 2').waitFor()
  const putsBeforeFloor = putBodies.length
  await dialog.getByRole('button', { name: /新增楼层/ }).click()
  const newFloorInput = dialog.getByLabel('编辑楼层名称 2')
  await newFloorInput.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '编辑楼层名称 2')
  const floorSelection = await newFloorInput.evaluate(element => ({ value: element.value, start: element.selectionStart, end: element.selectionEnd }))
  assert.equal(floorSelection.value, '新楼层 2')
  assert.equal(floorSelection.start, 0)
  assert.equal(floorSelection.end, floorSelection.value.length, '新增楼层后自动聚焦并全选默认名称')
  await page.keyboard.type('二层')
  assert.equal(await newFloorInput.inputValue(), '二层', '直接输入替换默认楼层名称')
  await page.keyboard.press('Enter')
  assert.equal(await dialog.count(), 1, '第一次 Enter 只确认当前楼层行，不保存整个弹窗')
  assert.equal(putBodies.length, putsBeforeFloor, '确认楼层不触发保存请求')
  assert.equal(await newFloorInput.evaluate(element => element === document.activeElement), false, '第一次 Enter 后退出楼层名称输入框')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(putBodies.length, putsBeforeFloor + 1, '第二次 Enter 保存带新楼层的整个弹窗')
  assert.ok(putBodies.at(-1).floors.some(floor => floor.floorName === '二层'), '新楼层被保存')

  await sidebar.getByRole('button', { name: '编辑项目设置', exact: true }).click()
  await dialog.getByLabel('编辑楼层名称 2').waitFor()
  const deletedFloorId = structure.floors.find(floor => floor.floorName === '二层').floorId
  await dialog.getByRole('button', { name: '删除楼层 二层', exact: true }).click()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await dialog.getByLabel('编辑楼层名称 2').waitFor({ state: 'detached' })
  const putsBeforeDelete = putBodies.length
  const remainingFloorInput = dialog.getByLabel('编辑楼层名称 1')
  const title = dialog.getByRole('heading', { name: '编辑项目与楼层', exact: true })
  const saveButton = dialog.getByRole('button', { name: '保存', exact: true })
  await remainingFloorInput.focus()
  await title.click()
  await page.keyboard.press('Enter')
  assert.equal(await saveButton.isEnabled(), true, '点击标题造成的失焦不能把一次 Enter 当作保存')
  assert.equal(putBodies.length, putsBeforeDelete)
  await remainingFloorInput.focus()
  await page.keyboard.press('Enter')
  await title.click()
  await page.keyboard.press('Enter')
  assert.equal(await saveButton.isEnabled(), true, '点击标题后，此前的两次 Enter 序列失效')
  assert.equal(putBodies.length, putsBeforeDelete, '待删除楼层没有被意外提交')
  await saveButton.click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(putBodies.length, putsBeforeDelete + 1)
  assert.deepEqual(putBodies.at(-1).deletedFloorIds, [deletedFloorId])

  assert.deepEqual(errors, [])
  console.log('空间结构弹窗交互通过：新增空间空白不误触、新增行自动聚焦全选、第一次 Enter 确认当前行、第二次独立 Enter 保存整个弹窗、持续按键和点标题均不提交待删楼层。API 全部模拟。')
} finally {
  await browser.close()
}
