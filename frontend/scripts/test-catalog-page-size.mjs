import assert from 'node:assert/strict'
import { computeCatalogAutoPageSize } from '../app/utils/catalogPageSize.ts'

assert.equal(computeCatalogAutoPageSize({ columns: 8, cardHeight: 240, rowGap: 16, availableHeight: 760 }), 24)
assert.equal(computeCatalogAutoPageSize({ columns: 5, cardHeight: 260, rowGap: 10, availableHeight: 120 }), 5, '空间不足一行时至少展示一行')
assert.equal(computeCatalogAutoPageSize({ columns: 5, cardHeight: 300, rowGap: 10, availableHeight: 600 }), 10, '不足完整一行时也补足下一行铺满屏幕')
assert.equal(computeCatalogAutoPageSize({ columns: 8, cardHeight: 200, rowGap: 10, availableHeight: 5000 }), 100, '自动条数设置上限')
assert.equal(computeCatalogAutoPageSize({ columns: 0, cardHeight: 0, rowGap: 0, availableHeight: 0 }), 1, '异常测量至少返回 1 条')
console.log('catalog auto page size tests passed')
