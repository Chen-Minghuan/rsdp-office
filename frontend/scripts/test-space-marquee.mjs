import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  const imports = [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)]
  for (const match of imports) {
    const spec = match[1]
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}
const { clipMarquee, marqueeRect, polygonIntersectsMarquee } = await import(await load(new URL('../app/utils/spatial/marqueeSelection.ts', import.meta.url)))

const geometry = outer => ({ type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer, outerVertexIds: outer.map((_, index) => `V-${index}`), holes: [], holeVertexIds: [] })
const box = (x1, y1, x2, y2) => ({ minX: x1, minY: y1, maxX: x2, maxY: y2 })
const square = geometry([[0, 0], [4000, 0], [4000, 3000], [0, 3000]])
const lShape = geometry([[0, 0], [4000, 0], [4000, 1000], [1000, 1000], [1000, 4000], [0, 4000]])

assert.deepEqual(marqueeRect({ x: 300, y: 900 }, { x: 100, y: 200 }), box(100, 200, 300, 900), '反向拖框归一化')
assert.equal(polygonIntersectsMarquee(square, box(100, 100, 3900, 2900)), true, '选框在空间内部')
assert.equal(polygonIntersectsMarquee(square, box(-100, -100, 4100, 3100)), true, '空间被选框完全框住')
assert.equal(polygonIntersectsMarquee(square, box(3900, 2900, 5000, 4000)), true, '选框与空间角部相交')
assert.equal(polygonIntersectsMarquee(square, box(-500, -500, 500, 500)), true, '选框覆盖空间角点')
assert.equal(polygonIntersectsMarquee(square, box(4000, 0, 5000, 3000)), true, '选框贴住空间边线')
assert.equal(polygonIntersectsMarquee(square, box(5000, 5000, 6000, 6000)), false, '分离选框不命中')
assert.equal(polygonIntersectsMarquee(lShape, box(1500, 1500, 2500, 2500)), false, '仅包围盒相交的凹多边形空缺处不命中')
assert.equal(polygonIntersectsMarquee(lShape, box(500, 1500, 1500, 2500)), true, '凹多边形实际轮廓相交')
assert.equal(polygonIntersectsMarquee(lShape, box(3500, 500, 3800, 700)), true, '凹多边形被框选覆盖的部分')
assert.equal(polygonIntersectsMarquee(square, box(2000, 1500, 2000, 1500)), true, '退化选框落在空间内')
assert.equal(polygonIntersectsMarquee(square, box(5000, 5000, 5000, 5000)), false, '退化选框落在空间外')
assert.equal(polygonIntersectsMarquee(null, box(0, 0, 100, 100)), false, '空几何不命中')
assert.deepEqual(clipMarquee(box(-10, -20, 130, 250), box(0, 0, 100, 200)), box(0, 0, 100, 200))
assert.equal(clipMarquee(box(110, 20, 130, 50), box(0, 0, 100, 200)), null)
assert.equal(polygonIntersectsMarquee(square, clipMarquee(box(-100, -100, 4200, 3200), box(4050, 0, 5000, 4000))), false)
console.log('空间框选几何判定通过，覆盖可见边界裁剪。')
