import assert from 'node:assert/strict'
import {
  CATALOG_PAGE_SIZE_OPTIONS,
  CATALOG_PAGE_SIZE_CUSTOM,
  CATALOG_DEFAULT_PAGE_SIZE,
  CATALOG_PAGE_SIZE_MIN,
  CATALOG_PAGE_SIZE_MAX,
  normalizeCatalogPageSize
} from '../app/utils/catalogPageSize.ts'

assert.deepEqual([...CATALOG_PAGE_SIZE_OPTIONS], [100, 150, 200], '固定档位为 100/150/200')
assert.equal(CATALOG_PAGE_SIZE_CUSTOM, 'custom')
assert.equal(CATALOG_DEFAULT_PAGE_SIZE, 100, '默认每页 100 条')
assert.equal(CATALOG_PAGE_SIZE_MIN, 1)
assert.equal(CATALOG_PAGE_SIZE_MAX, 500)

assert.equal(normalizeCatalogPageSize(100), 100)
assert.equal(normalizeCatalogPageSize('150'), 150)
assert.equal(normalizeCatalogPageSize(' 37 '), 37, '自定义条数允许任意 1-500 的整数')
assert.equal(normalizeCatalogPageSize(500), 500)
assert.equal(normalizeCatalogPageSize(12.9), 12, '小数向下取整')
assert.equal(normalizeCatalogPageSize(0), 100, '小于 1 回退默认')
assert.equal(normalizeCatalogPageSize(501), 100, '超过 500 回退默认')
assert.equal(normalizeCatalogPageSize(-3), 100)
assert.equal(normalizeCatalogPageSize(''), 100, '空值回退默认')
assert.equal(normalizeCatalogPageSize('abc'), 100, '非数字回退默认')
assert.equal(normalizeCatalogPageSize(null), 100)
assert.equal(normalizeCatalogPageSize(undefined), 100)

console.log('catalog page size tests passed')
