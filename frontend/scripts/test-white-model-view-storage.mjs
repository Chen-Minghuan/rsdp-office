import assert from 'node:assert/strict'
import {
  clearWhiteModelCameraView,
  normalizeWhiteModelView,
  readWhiteModelCameraView,
  whiteModelViewStorageKey,
  writeWhiteModelCameraView,
} from '../app/utils/whiteModelViewStorage.ts'

assert.equal(whiteModelViewStorageKey('', '', ''), 'rsdp-office-white-model-view:local:default:default')
assert.equal(
  whiteModelViewStorageKey('user-1', 'floor-1', 'zone-1'),
  'rsdp-office-white-model-view:user-1:floor-1:zone-1',
)

const view = { position: [100, 200, 300], target: [10, 0, 20] }
assert.deepEqual(normalizeWhiteModelView({ version: 1, ...view }), view)
assert.equal(normalizeWhiteModelView({ version: 2, ...view }), null)
assert.equal(normalizeWhiteModelView({ ...view }), null)
assert.equal(normalizeWhiteModelView({ version: 1, position: [0, 0, 0], target: [0, 0, 0] }), null)
assert.equal(normalizeWhiteModelView({ version: 1, position: [0, 0], target: [1, 0, 0] }), null)
assert.equal(normalizeWhiteModelView({ version: 1, position: [NaN, 0, 0], target: [1, 0, 0] }), null)
assert.equal(normalizeWhiteModelView({ version: 1, position: [Infinity, 0, 0], target: [1, 0, 0] }), null)
assert.equal(normalizeWhiteModelView({ version: 1, position: ['0', 0, 0], target: [1, 0, 0] }), null)
assert.equal(normalizeWhiteModelView(null), null)
assert.equal(normalizeWhiteModelView([]), null)

// SSR 或没有 window 时安全降级
assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), null)
assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-1', view), false)
assert.equal(clearWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), false)

const originalWindow = globalThis.window
const storage = new Map()
let failStorage = false
globalThis.window = {
  localStorage: {
    getItem(key) { if (failStorage) throw new Error('denied'); return storage.get(key) ?? null },
    setItem(key, value) { if (failStorage) throw new Error('denied'); storage.set(key, String(value)) },
    removeItem(key) { if (failStorage) throw new Error('denied'); storage.delete(key) },
  },
}
try {
  const key = whiteModelViewStorageKey('user-1', 'floor-1', 'zone-1')
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), null)
  assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-1', view), true)
  assert.equal(storage.get(key), JSON.stringify({ version: 1, ...view }))
  assert.deepEqual(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), view)
  // 账号、楼层、空间相互隔离
  assert.equal(readWhiteModelCameraView('user-2', 'floor-1', 'zone-1'), null)
  assert.equal(readWhiteModelCameraView('user-1', 'floor-2', 'zone-1'), null)
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-2'), null)

  // 非法写入与脏数据读取
  assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-1', { position: [0, 0, 0], target: [0, 0, 0] }), false)
  storage.set(key, '{bad json')
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), null)
  storage.set(key, JSON.stringify({ version: 1, position: [0, 0, 0], target: [0, 0, 0] }))
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), null)
  storage.delete(key)

  assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-1', view), true)
  assert.equal(clearWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), true)
  assert.equal(storage.has(key), false)
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), null)
  // 清除当前空间不影响其他空间
  assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-2', view), true)
  assert.equal(clearWhiteModelCameraView('user-1', 'floor-1', 'zone-1'), true)
  assert.deepEqual(readWhiteModelCameraView('user-1', 'floor-1', 'zone-2'), view)

  // localStorage 异常时安全失败，不误报成功
  failStorage = true
  assert.equal(readWhiteModelCameraView('user-1', 'floor-1', 'zone-2'), null)
  assert.equal(writeWhiteModelCameraView('user-1', 'floor-1', 'zone-2', view), false)
  assert.equal(clearWhiteModelCameraView('user-1', 'floor-1', 'zone-2'), false)
} finally {
  failStorage = false
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
}

console.log('White model view storage passed: key isolation, normalize, round-trip, clear, fallbacks')
