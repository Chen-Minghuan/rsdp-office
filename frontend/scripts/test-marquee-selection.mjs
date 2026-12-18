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

const { rectMatchesMarquee } = await import(await load(new URL('../app/utils/officeCanvasView.ts', import.meta.url)))

const marquee = { left: 100, right: 500, top: 100, bottom: 400 }
const inside = { x: 150, y: 150, w: 200, h: 100 }
const exactBoundary = { x: 100, y: 100, w: 400, h: 300 }
const partial = { x: 400, y: 150, w: 200, h: 100 }
const outside = { x: 600, y: 150, w: 100, h: 100 }

// 默认模式（exact=false）：相交即选中
assert.equal(rectMatchesMarquee(inside, marquee, false), true)
assert.equal(rectMatchesMarquee(exactBoundary, marquee, false), true)
assert.equal(rectMatchesMarquee(partial, marquee, false), true)
assert.equal(rectMatchesMarquee(outside, marquee, false), false)

// 精确框选（exact=true）：仅完整包围才选中
assert.equal(rectMatchesMarquee(inside, marquee, true), true)
assert.equal(rectMatchesMarquee(exactBoundary, marquee, true), true)
assert.equal(rectMatchesMarquee(partial, marquee, true), false)
assert.equal(rectMatchesMarquee(outside, marquee, true), false)

console.log('test-marquee-selection: all 8 assertions passed')
