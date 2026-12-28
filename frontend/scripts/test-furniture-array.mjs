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

const arrange = await import(await load(new URL('../app/utils/furnitureArray.ts', import.meta.url)))
const { FURNITURE_ARRAY_MAX_COPIES, furnitureArrayOptionsProblem, planFurnitureArrayPreview, planFurnitureArrayCopies } = arrange
const item = (id, x, y, w = 800, h = 500, rotation = 0, extra = {}) => ({
  id, kind: 'furniture', zoneId: 'ROOM', furnitureTemplateId: 'desk-straight-desk-only', productId: '',
  label: id, x, y, w, h, rotation, ...extra,
})
const items = [item('A', 1000, 1000), item('B', 2600, 1600, 1200, 700), item('C', 4500, 900, 600, 400)]
const options = { columns: 3, rows: 2, gapXMm: 200, gapYMm: 300 }

// 1. 阵列参数校验。
assert.equal(furnitureArrayOptionsProblem(options), null)
assert.match(furnitureArrayOptionsProblem({ columns: 0, rows: 2, gapXMm: 0, gapYMm: 0 }), /列数/)
assert.match(furnitureArrayOptionsProblem({ columns: 20, rows: 20, gapXMm: 0, gapYMm: 0 }), new RegExp(String(FURNITURE_ARRAY_MAX_COPIES)))
assert.match(furnitureArrayOptionsProblem({ columns: 2, rows: 2, gapXMm: -1, gapYMm: 0 }), /横向间距/)

// 2. 预览：以所选整体包围框为单元，从左上角开始生成除原样本外的副本。
{
  const cells = planFurnitureArrayPreview(items, options)
  assert.equal(cells.length, (3 * 2 - 1) * items.length)
  const firstRight = cells.find(item => item.sourceId === 'A' && item.cell === 1)
  assert.equal(firstRight.x, 1000 + 4100 + 200)
  assert.equal(firstRight.y, 1000)
  const firstSecondRow = cells.find(item => item.sourceId === 'A' && item.cell === 3)
  assert.equal(firstSecondRow.x, 1000)
  assert.equal(firstSecondRow.y, 1000 + 1400 + 300)
  assert.equal(new Set(cells.map(item => item.id)).size, cells.length, '预览临时 ID 唯一')
}

// 3. 阵列副本与预览共用位置公式，并清掉商品引用/旧手动关系。
{
  const plan = planFurnitureArrayCopies(items, options, (source, cell) => `array-preview:${source.id}:${cell}`)
  const preview = planFurnitureArrayPreview(items, options)
  assert.equal(plan.copies.length, preview.length)
  assert.deepEqual(plan.copies.map(item => [item.id, item.x, item.y]), preview.map(item => [item.id, item.x, item.y]))
  assert.ok(plan.copies.every(item => item.layoutConfirmed === false && item.productId === ''))
  assert.deepEqual(planFurnitureArrayCopies([items[0]], { columns: 1, rows: 1, gapXMm: 0, gapYMm: 0 }, () => 'X').copies, [], '1×1 不生成副本')
  const rotated = planFurnitureArrayPreview([item('R', 1000, 1000, 800, 500, 90)], { columns: 2, rows: 1, gapXMm: 100, gapYMm: 0 })
  assert.equal(rotated.length, 1)
  assert.equal(rotated[0].x, 1000 + 500 + 100, '旋转后按实际占地宽度偏移')
}

{
  const originals = [item('FIRST', 500, 500), item('SECOND', 1600, 500)]
  const { sourceUpdates, copies } = planFurnitureArrayCopies(originals, { columns: 2, rows: 1, gapXMm: 10, gapYMm: 0 }, (source, cell) => `${source.id}-${cell}`)
  assert.deepEqual(sourceUpdates.map(change => change.patch.manualDeskRole), ['main', 'continuation'])
  assert.equal(sourceUpdates[1].patch.manualParentId, originals[0].id)
  assert.equal(copies[0].manualParentId, originals[1].id)
}

// 4. 主续规则：职员桌系列（含独立普通职员桌）阵列按每排重建主续；其他家具不参与。
{
  const plan = planFurnitureArrayCopies([item('D', 1000, 1000)], { columns: 3, rows: 3, gapXMm: 0, gapYMm: 800 }, (_, cell) => `F${cell}`)
  assert.equal(plan.copies.length, 8)
  assert.deepEqual(plan.sourceUpdates.map(update => update.id), ['D'], '独立职员桌首次阵列补齐主桌分组')
  const sourceMain = plan.sourceUpdates[0].patch
  assert.equal(sourceMain.manualDeskRole, 'main')
  assert.ok(sourceMain.manualGroupId?.startsWith('array-mg:'))
  const row0 = plan.copies.slice(0, 2)
  const row1 = plan.copies.slice(2, 5)
  const row2 = plan.copies.slice(5, 8)
  assert.deepEqual(row0.map(copy => copy.manualDeskRole), ['continuation', 'continuation'])
  assert.ok(row0.every(copy => copy.manualGroupId === sourceMain.manualGroupId), '第一排副本续在原主桌同组')
  assert.equal(row0[0].manualParentId, 'D')
  assert.equal(row0[1].manualParentId, row0[0].id)
  for (const row of [row1, row2]) {
    assert.deepEqual(row.map(copy => copy.manualDeskRole), ['main', 'continuation', 'continuation'])
    assert.ok(row.every(copy => copy.manualGroupId === row[0].manualGroupId), '同排副本同组')
    assert.notEqual(row[0].manualGroupId, sourceMain.manualGroupId, '不同排是不同组')
    assert.equal(row[0].manualParentId, undefined)
    assert.equal(row[1].manualParentId, row[0].id)
    assert.equal(row[2].manualParentId, row[1].id)
    assert.equal(row[1].manualParentAnchorId, 'row-right')
  }
  assert.notEqual(row1[0].manualGroupId, row2[0].manualGroupId, '每一排单独成组')

  // 已有分组不动源数据；第一排副本直接挂原主桌和原组。
  const groupedSource = item('M', 1000, 1000, 800, 500, 0, {
    manualGroupId: 'G0', manualUnitId: 'U0', manualUnitIndex: 0, manualDeskRole: 'main',
  })
  const groupedPlan = planFurnitureArrayCopies([groupedSource], { columns: 2, rows: 2, gapXMm: 0, gapYMm: 800 }, (_, cell) => `G${cell}`)
  assert.equal(groupedPlan.sourceUpdates.length, 0)
  assert.equal(groupedPlan.copies[0].manualGroupId, 'G0')
  assert.equal(groupedPlan.copies[0].manualParentId, 'M')
  assert.equal(groupedPlan.copies[1].manualDeskRole, 'main')
  assert.notEqual(groupedPlan.copies[1].manualGroupId, 'G0')

  // 职员 Y 桌（含 -desk-only 模板）也参与主续；椅子、主管桌等不参与。
  const yPlan = planFurnitureArrayCopies([{ ...item('Y', 1000, 1000), furnitureTemplateId: 'desk-y-desk-only' }], { columns: 2, rows: 2, gapXMm: 0, gapYMm: 800 }, (_, cell) => `Y${cell}`)
  assert.deepEqual(yPlan.copies.map(copy => copy.manualDeskRole), ['continuation', 'main', 'continuation'], 'Y 桌阵列每排一组主续')
  for (const templateId of ['chair-office', 'desk-manager-desk-only', 'desk-executive-desk-only']) {
    const other = { ...item('O', 1000, 1000), furnitureTemplateId: templateId }
    const otherPlan = planFurnitureArrayCopies([other], { columns: 2, rows: 2, gapXMm: 0, gapYMm: 800 }, (_, cell) => `O-${templateId}-${cell}`)
    assert.ok(otherPlan.copies.every(copy => !copy.manualGroupId && !copy.manualDeskRole && !copy.manualParentId), templateId + ' 没有主续之分')
    assert.equal(otherPlan.sourceUpdates.length, 0)
  }
}

console.log('furniture array tests passed')
