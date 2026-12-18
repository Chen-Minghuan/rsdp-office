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

const { composeBatchRenameItems, planZoneRenames } = await import(await load(new URL('../app/utils/spatial/spaceBatchRename.ts', import.meta.url)))

const zones = [
  { id: 'A', name: '会议室 A' },
  { id: 'B', name: '会议室 B' },
  { id: 'C', name: '开放办公区' },
]

// 1. 前缀只作用于已勾选空间，保持列表顺序并去除前后空格。
assert.deepEqual(composeBatchRenameItems(zones, ['B', 'A'], 'prefix', '  北区  '), [
  { zoneId: 'A', name: '北区-会议室 A' },
  { zoneId: 'B', name: '北区-会议室 B' },
])
// 2. 后缀使用相同连接规则。
assert.deepEqual(composeBatchRenameItems(zones, new Set(['A']), 'suffix', '2026'), [
  { zoneId: 'A', name: '会议室 A-2026' },
])
// 3. 空白输入不生成任何重命名项。
assert.deepEqual(composeBatchRenameItems(zones, ['A', 'B'], 'prefix', '   '), [])
assert.deepEqual(composeBatchRenameItems(zones, ['A'], 'suffix', ''), [])
// 4. 未知勾选 ID 忽略，重复勾选 ID 不产生重复项。
assert.deepEqual(composeBatchRenameItems(zones, ['B', 'B', 'MISSING'], 'prefix', 'P'), [
  { zoneId: 'B', name: 'P-会议室 B' },
])
// 5. 空勾选集合不生成重命名项。
assert.deepEqual(composeBatchRenameItems(zones, [], 'suffix', 'S'), [])

const objects = [
  { id: 'Z1', kind: 'zone', name: '会议室 A' },
  { id: 'Z2', kind: 'zone', name: '会议室 B', locked: true },
  { id: 'Z3', kind: 'zone', name: '开放办公区' },
  { id: 'F1', kind: 'furniture', name: '家具' },
]
// 6. 正常规划只更新目标空间，名称去除首尾空白。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z1', name: '  北区-会议室 A  ' }, { zoneId: 'Z3', name: '南区-开放办公区' }])
  assert.deepEqual([...plan.updates], [['Z1', '北区-会议室 A'], ['Z3', '南区-开放办公区']])
  assert.equal(plan.skippedLocked, 0)
}
// 7. 空白名称、未知 ID 和非空间对象不参与重命名。
{
  const plan = planZoneRenames(objects, [
    { zoneId: 'Z1', name: '   ' }, { zoneId: 'F1', name: '家具改名' }, { zoneId: 'MISSING', name: '不存在' },
  ])
  assert.equal(plan.updates.size, 0)
  assert.equal(plan.skippedLocked, 0)
}
// 8. 名称未变化不写入更新，也不触发保存。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z1', name: '会议室 A' }])
  assert.equal(plan.updates.size, 0)
}
// 9. 锁定空间跳过并计数，其他勾选项仍更新。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z1', name: '北区-会议室 A' }, { zoneId: 'Z2', name: '北区-会议室 B' }])
  assert.deepEqual([...plan.updates], [['Z1', '北区-会议室 A']])
  assert.equal(plan.skippedLocked, 1)
}
// 10. 锁定空间名称未变化时不误报跳过。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z2', name: '会议室 B' }])
  assert.equal(plan.updates.size, 0)
  assert.equal(plan.skippedLocked, 0)
}
// 11. 同一空间重复提交只产生一条更新，后提交名称生效。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z1', name: '北区-会议室 A' }, { zoneId: 'Z1', name: '东区-会议室 A' }])
  assert.deepEqual([...plan.updates], [['Z1', '东区-会议室 A']])
}
// 12. 重复的锁定空间项按空间去重计数；空项不报错。
{
  const plan = planZoneRenames(objects, [{ zoneId: 'Z2', name: 'P-会议室 B' }, { zoneId: 'Z2', name: 'S-会议室 B' }])
  assert.equal(plan.updates.size, 0)
  assert.equal(plan.skippedLocked, 1)
  assert.deepEqual(planZoneRenames(objects, []), { updates: new Map(), skippedLocked: 0, problem: null })
}
assert.match(planZoneRenames(objects, [{ zoneId: 'Z1', name: '北'.repeat(40) + '-' + '长'.repeat(180) },
  { zoneId: 'Z3', name: '北-办公区' }]).problem, /完整空间名称不能超过 200 个字符/)
assert.equal(planZoneRenames(objects, [{ zoneId: 'Z1', name: '🪑'.repeat(200) }]).problem, null)
assert.equal(planZoneRenames(objects, [{ zoneId: 'Z2', name: '长'.repeat(201) }]).problem, null, '锁定目标跳过长度校验')
console.log('空间批量重命名纯函数通过，覆盖完整名称长度和锁定跳过。')
