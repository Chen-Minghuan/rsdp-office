import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

// 底图测距纯函数：吸轴与读数（已校准场景点坐标即毫米）。
const source = stripTypeScriptTypes(await readFile(new URL('../app/utils/spatial/reviewMeasure.ts', import.meta.url), 'utf8'))
const { snapAxisPoint, measureAxis, measureText } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

const start = { x: 1000, y: 2000 }
// 水平吸轴：屏幕 8px 容差内（此处直接给场景单位容差 10）
const horizontal = snapAxisPoint(start, { x: 2200, y: 2006 }, 10)
assert.deepEqual(horizontal.point, { x: 2200, y: 2000 })
assert.equal(horizontal.axis, 'horizontal')
// 垂直吸轴
const vertical = snapAxisPoint(start, { x: 995, y: 800 }, 10)
assert.deepEqual(vertical.point, { x: 1000, y: 800 })
assert.equal(vertical.axis, 'vertical')
// 斜向不吸轴
const diagonal = snapAxisPoint(start, { x: 2200, y: 900 }, 10)
assert.deepEqual(diagonal.point, { x: 2200, y: 900 })
assert.equal(diagonal.axis, null)
// 起点附近两点都小于容差时不吸轴，避免误锁轴
assert.equal(snapAxisPoint(start, { x: 1004, y: 2003 }, 10).axis, null)

assert.equal(measureAxis(start, { x: 2200, y: 2000 }), 'horizontal')
assert.equal(measureText(start, { x: 2200, y: 2000 }), '1,200 mm')
assert.equal(measureText(start, { x: 1000, y: 800 }), '1,200 mm')
// 斜向：宽深分量 + 斜距（3-4-5）
assert.equal(measureText({ x: 0, y: 0 }, { x: 1200, y: 1600 }), '宽 1,200 × 深 1,600 mm · 斜距 2,000 mm')
console.log('review-measure: axis snap and readout passed')
