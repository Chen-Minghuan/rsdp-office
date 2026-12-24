import assert from 'node:assert/strict'
import {
  clearWhiteModelViewpoint,
  normalizeWhiteModelViewpoint,
  readWhiteModelViewpoint,
  whiteModelViewpointStorageKey,
  writeWhiteModelViewpoint,
} from '../app/utils/whiteModelViewpoint.ts'

const values = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  },
}

const viewpoint = {
  position: [1200, 2400, 3000],
  target: [0, 400, 0],
  zoom: 1,
  photoView: 'eye',
}

assert.equal(whiteModelViewpointStorageKey('', ''), 'rsdp-office-white-model-viewpoints:local:default')
assert.equal(whiteModelViewpointStorageKey('user-1', 'floor-1'), 'rsdp-office-white-model-viewpoints:user-1:floor-1')
assert.deepEqual(normalizeWhiteModelViewpoint(viewpoint), viewpoint)
assert.equal(normalizeWhiteModelViewpoint({ ...viewpoint, position: [0, 400, 0] }), null, '相机不能与目标重合')
assert.equal(normalizeWhiteModelViewpoint({ ...viewpoint, position: [0, Number.NaN, 0] }), null, '非法坐标必须丢弃')
assert.equal(normalizeWhiteModelViewpoint({ ...viewpoint, target: [1, 2] }), null)
assert.deepEqual(
  normalizeWhiteModelViewpoint({ ...viewpoint, zoom: -1, photoView: 'other' }),
  { ...viewpoint, zoom: 1, photoView: 'overview' },
  '缺失或非法的缩放与取景模式应安全降级',
)

assert.equal(readWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), null)
assert.equal(writeWhiteModelViewpoint('user-1', 'floor-1', 'Z1', viewpoint), true)
assert.deepEqual(readWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), viewpoint)
assert.equal(readWhiteModelViewpoint('user-2', 'floor-1', 'Z1'), null, '账号之间隔离')
assert.equal(readWhiteModelViewpoint('user-1', 'floor-2', 'Z1'), null, '楼层之间隔离')
assert.equal(readWhiteModelViewpoint('user-1', 'floor-1', 'Z2'), null, '空间之间隔离')

const other = { ...viewpoint, position: [3000, 1800, 1200], target: [500, 300, 100], photoView: 'overview' }
assert.equal(writeWhiteModelViewpoint('user-1', 'floor-1', 'Z2', other), true)
assert.equal(clearWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), true)
assert.equal(readWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), null)
assert.deepEqual(readWhiteModelViewpoint('user-1', 'floor-1', 'Z2'), other, '清除只影响当前空间')
assert.equal(clearWhiteModelViewpoint('user-1', 'floor-1', 'Z2'), true)
assert.equal(values.has(whiteModelViewpointStorageKey('user-1', 'floor-1')), false, '最后一个空间清除后移除存储键')

values.set(whiteModelViewpointStorageKey('user-1', 'floor-1'), '{broken')
assert.equal(readWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), null, '损坏 JSON 按未保存处理')
values.set(whiteModelViewpointStorageKey('user-1', 'floor-1'), JSON.stringify({ version: 1, zones: { Z1: { ...viewpoint, position: [1, 2] }, Z2: other } }))
assert.equal(readWhiteModelViewpoint('user-1', 'floor-1', 'Z1'), null)
assert.deepEqual(readWhiteModelViewpoint('user-1', 'floor-1', 'Z2'), other, '有效空间不受其他损坏记录影响')

console.log('白模视角存储通过：校验、账号/楼层/空间隔离、单空间清除与损坏数据降级。')
