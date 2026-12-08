import assert from 'node:assert/strict'
import { isProductApplying } from '../app/utils/productApplicationState.ts'

assert.equal(isProductApplying(true, 'RSPU', 'RSPU'), true, '被点击的商品应显示应用中')
assert.equal(isProductApplying(true, 'RSPU', 'RSPU2'), false, '其他收藏商品不得显示应用中')
assert.equal(isProductApplying(true, null, 'RSPU'), false, '无商品标识的全局保存不得让任何卡片显示应用中')
assert.equal(isProductApplying(false, 'RSPU', 'RSPU'), false, '应用结束后必须恢复正常文案')

console.log('Product application state passed: only the applied product is busy')
