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

const { captureFurnitureStyle, applyFurnitureStyle, sameFurnitureStyle, furnitureStyleFootprintChanged } = await import(await load(new URL('../app/utils/furnitureStyle.ts', import.meta.url)))
const { furnitureLockedProblem } = await import(await load(new URL('../app/utils/furnitureLock.ts', import.meta.url)))

const source = {
  id: 'SRC', kind: 'furniture', zoneId: 'ROOM-A', furnitureTemplateId: 'desk-straight',
  moduleSnapshot: undefined, label: '职员桌', x: 100, y: 200, w: 1400, h: 700, rotation: 90,
  heightMm: 750, wingWidthMm: 600, mirrorX: true, mirrorY: false,
  productId: 'P-SRC', productSelection: { product: { id: 'P-SRC', name: '源商品' }, cartLineId: 'L-SRC', sourceCanvasRevision: 3 },
  locked: true, layoutConfirmed: true, manualGroupId: 'MG', manualUnitId: 'MU', layoutGroupId: 'LG',
}
const target = {
  id: 'TGT', kind: 'furniture', zoneId: 'ROOM-B', furnitureTemplateId: 'chair-office',
  moduleSnapshot: { id: 'custom-chair', name: '自定义椅', glyphTemplateId: 'chair-office', category: '座椅', widthMm: 600, depthMm: 600 },
  label: '办公椅', x: 900, y: 800, w: 600, h: 600, rotation: 0, mirrorX: false, mirrorY: true,
  productId: 'P-TGT', productSelection: { product: { id: 'P-TGT', name: '目标商品' }, cartLineId: 'L-TGT', sourceCanvasRevision: 5 },
  locked: false, layoutConfirmed: true, manualGroupId: 'MG-T', manualUnitId: 'MU-T', layoutParentId: undefined,
}
const originalSource = JSON.stringify(source)
const originalTarget = JSON.stringify(target)

// 1. 复制样式只读取约定的样式字段，不修改源对象。
const style = captureFurnitureStyle(source)
assert.equal(JSON.stringify(source), originalSource, '复制样式不修改源家具')
assert.deepEqual(style, {
  furnitureTemplateId: 'desk-straight', moduleSnapshot: undefined, label: '职员桌',
  w: 1400, h: 700, heightMm: 750, wingWidthMm: 600, mirrorX: true, mirrorY: false,
})
assert.equal('id' in style || 'x' in style || 'rotation' in style || 'zoneId' in style || 'productId' in style || 'locked' in style, false, '样式快照不包含位置/归属/商品/锁定字段')
assert.equal('manualGroupId' in style, false, '样式快照不包含组合关系字段')

// 2. 应用样式只更新样式字段，其余属性保持原样。
const applied = applyFurnitureStyle(target, style)
assert.equal(JSON.stringify(target), originalTarget, '应用样式不修改原目标对象')
assert.deepEqual(
  applied, {
    ...target,
    furnitureTemplateId: 'desk-straight',
    moduleSnapshot: undefined,
    label: '职员桌',
    w: 1400,
    h: 700,
    heightMm: 750,
    wingWidthMm: 600,
    mirrorX: true,
    mirrorY: false,
  },
)
for (const key of ['id', 'kind', 'zoneId', 'x', 'y', 'rotation', 'productId', 'productSelection', 'locked', 'layoutConfirmed', 'manualGroupId', 'manualUnitId']) {
  assert.deepEqual(applied[key], target[key], `粘贴样式不改变 ${key}`)
}
assert.equal(applied.x, target.x, '粘贴样式不移动位置')
assert.equal(applied.rotation, target.rotation, '粘贴样式不改变旋转角度')
assert.equal(applied.locked, target.locked, '粘贴样式不改变锁定状态')
assert.equal(applied.layoutConfirmed, target.layoutConfirmed, '应用函数本身不修改排版确认字段')

// 3. 自定义模块快照按值复制，后续改源不影响已复制样式。
const custom = { ...source, furnitureTemplateId: 'custom-id', moduleSnapshot: { id: 'custom-id', name: '自定义', glyphTemplateId: 'desk-straight', category: '工位', widthMm: 1200, depthMm: 600 } }
const customStyle = captureFurnitureStyle(custom)
custom.moduleSnapshot.name = '被改名的源'
assert.equal(customStyle.moduleSnapshot.name, '自定义', '样式快照与源对象深拷贝隔离')
const customApplied = applyFurnitureStyle(target, customStyle)
customStyle.moduleSnapshot.name = '再次改名'
assert.equal(customApplied.moduleSnapshot.name, '自定义', '应用后的家具快照与样式快照隔离')

// 4. 样式相等判断覆盖布尔缺省值与空模块快照。
assert.equal(sameFurnitureStyle(target, captureFurnitureStyle(target)), true)
assert.equal(sameFurnitureStyle(target, captureFurnitureStyle(source)), false)
assert.equal(sameFurnitureStyle({ ...target, mirrorX: undefined, mirrorY: undefined, moduleSnapshot: undefined }, captureFurnitureStyle({ ...target, moduleSnapshot: undefined, mirrorX: false, mirrorY: false })), true, '缺省布尔值视为未镜像')

// 5. 占地相关字段变化判断（款式、尺寸、侧翼、镜像）；仅名称变化不算。
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle(source)), true)
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle({ ...target })), false)
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle({ ...target, label: '只改名字' })), false, '只改名称不改变占地')
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle({ ...target, w: 800 })), true)
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle({ ...target, wingWidthMm: 700 })), true)
assert.equal(furnitureStyleFootprintChanged(target, captureFurnitureStyle({ ...target, mirrorX: !target.mirrorX })), true)

// 6. 锁定拦截纯函数。
assert.equal(furnitureLockedProblem([{ locked: false }, {}], '移动家具'), null)
assert.equal(furnitureLockedProblem([{ locked: false }, { locked: true }], '移动家具'), '已锁定，请先解锁后再移动家具')
assert.equal(furnitureLockedProblem([{ locked: true }], '删除家具'), '已锁定，请先解锁后再删除家具')

console.log('test-furniture-style: all assertions passed')
