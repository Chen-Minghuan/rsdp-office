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
    if (spec === 'polygon-clipping') {
      source = source.replaceAll(`'${spec}'`, `'${new URL('../node_modules/polygon-clipping/dist/polygon-clipping.esm.js', import.meta.url).href}'`)
      continue
    }
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}
const measurements = await import(await load(new URL('../app/utils/objectMeasurements.ts', import.meta.url)))
const { ringDistance, selectionMeasurements, collectMeasureTargets, linkAnnotationLabels } = measurements

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const worldRect = (x, y, w, h) => [[x, -y], [x + w, -y], [x + w, -(y + h)], [x, -(y + h)]]
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${actual} != ${expected}`)
const zone = { id: 'ROOM-1', kind: 'zone', name: '测试空间', reviewUnit: 'mm', polygon: rect(0, 0, 10000, 8000), obstacles: [], facilities: [], layoutRegions: [] }
const furniture = (id, x, y, w = 1200, h = 600) => ({ id, kind: 'furniture', x, y, w, h, rotation: 0, mirrorX: false, label: id })
const facility = (id, x, y, w, h, extra = {}) => ({ facilityId: id, kind: 'FIRE_FACILITY', spaceId: 'ROOM-1', shape: 'polygon', pointsMm: worldRect(x, y, w, h), visible: true, ...extra })
const region = (id, x, y, w, h, extra = {}) => ({ regionId: id, spaceId: 'ROOM-1', name: id, polygonMm: worldRect(x, y, w, h), visible: true, enabled: true, ...extra })
const obstacle = (id, x, y, w, h) => ({ id, label: '柱', x, y, w, h })
const selection = (extra = {}) => ({ furnitureIds: [], facilityIds: [], obstacleIds: [], regionIds: [], channelIds: [], ...extra })
const find = (labels, kind) => labels.find(label => label.kind === kind)

// 1. 边到边距离：同轴重叠时取水平净距，最近点落在投影重叠区间内。
{
  const result = ringDistance(rect(0, 0, 1000, 600), rect(1600, 0, 1000, 600))
  close(result.distanceMm, 600, '水平净距')
  assert.equal(result.from[0], 1000)
  assert.equal(result.to[0], 1600)
  assert.ok(result.from[1] >= 0 && result.from[1] <= 600)
}

// 2. 两轴都错开时取斜向最近点。
{
  const result = ringDistance(rect(0, 0, 1000, 600), rect(1600, 1000, 1000, 600))
  close(result.distanceMm, 721.110255, '斜向净距')
  close(result.from[0], 1000, '最近点 x')
  close(result.from[1], 600, '最近点 y')
}

// 3. 包含关系按 0 处理，标注点放在被包住对象中心。
{
  const result = ringDistance(rect(0, 0, 5000, 5000), rect(1000, 1000, 1000, 1000))
  assert.equal(result.distanceMm, 0)
  assert.deepEqual(result.from, [1500, 1500])
  assert.deepEqual(result.to, [1500, 1500])
}

// 4. 单选家具：全局最近的一个对象（不按类各取一个）。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0), furniture('F2', 2000, 0), furniture('F3', 6000, 4000)],
    facilities: [facility('S1', 0, 1200, 300, 300)],
    obstacles: [obstacle('O1', 3000, 0, 600, 600)],
    regions: [region('R1', 0, 2000, 1000, 1000)],
    channels: [{ id: 'C1', orientation: 'vertical', rect: { x: 5000, y: 0, w: 900, h: 8000 } }],
    selection: selection({ furnitureIds: ['F1'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 1, '单选只显示最近 1 个')
  assert.equal(labels[0].kind, 'facility', '最近的是设施')
  close(labels[0].distanceMm, 600, '设施净距')
  assert.ok(!labels[0].id.endsWith('F1'), '不测量选中对象自身')
}

// 5. 多选家具：所有选中家具两两净距（不再只取最近一对）。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0), furniture('F2', 2000, 0), furniture('F3', 5000, 0)],
    facilities: [], obstacles: [], regions: [], channels: [],
    selection: selection({ furnitureIds: ['F1', 'F2'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 1, '两件家具一对')
  const group = labels[0]
  assert.equal(group.label, '组内')
  close(group.distanceMm, 800, '组内净距')

  const three = selectionMeasurements({ ...input, selection: selection({ furnitureIds: ['F1', 'F2', 'F3'] }) })
  assert.equal(three.length, 3, '三件家具三对')
  assert.deepEqual(three.map(label => Math.round(label.distanceMm)), [800, 3800, 1800])
}

// 5b. 跨类型多选：每个选中对象两两测距，柱–家具/家具–通道都能输出。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0)],
    facilities: [], obstacles: [obstacle('O1', 3000, 0, 600, 600)], regions: [],
    channels: [{ id: 'C1', orientation: 'vertical', rect: { x: 5000, y: 0, w: 900, h: 8000 } }],
    selection: selection({ furnitureIds: ['F1'], obstacleIds: ['O1'], channelIds: ['C1'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 3, '三个对象三条两两净距')
  const column = labels.find(label => label.id.includes('obstacle:O1'))
  assert.ok(column, '柱与家具')
  close(column.distanceMm, 1800, '柱与家具净距')
  assert.equal(column.text, '家具–柱 1,800 mm')
  const channel = labels.find(label => label.id.includes('furniture:F1') && label.id.includes('channel:C1'))
  assert.ok(channel, '家具与通道')
  close(channel.distanceMm, 3800, '家具与通道净距')
  assert.equal(channel.text, '家具–通道 3,800 mm')
}

// 5c. 单选建筑标注时仍能测到家具（预览布局里的家具也必须参与）。
{
  const input = {
    zone,
    furniture: [furniture('PREVIEW', 0, 0)],
    facilities: [], obstacles: [obstacle('O1', 2000, 0, 600, 600)], regions: [], channels: [],
    selection: selection({ obstacleIds: ['O1'] }),
  }
  const label = find(selectionMeasurements(input), 'furniture')
  assert.ok(label, '选中柱子时输出最近家具')
  close(label.distanceMm, 800, '柱–家具净距')
}

// 5d. 同类建筑标注多选（门洞净空 + 窗）：两者之间输出一条净距。
{
  const input = {
    zone,
    furniture: [],
    facilities: [],
    obstacles: [obstacle('DOOR', 0, 0, 900, 600), { ...obstacle('WINDOW', 3000, 0, 1200, 1), label: '窗' }],
    regions: [], channels: [],
    selection: selection({ obstacleIds: ['DOOR', 'WINDOW'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 1, '门洞与窗两两一条')
  assert.ok(labels[0].id.includes('obstacle:DOOR') && labels[0].id.includes('obstacle:WINDOW'), '包含门洞–窗')
  close(labels[0].distanceMm, 2100, '门洞–窗净距')
}

// 6. 选中通道：全局最近的一个对象（家具）。
{
  const input = {
    zone,
    furniture: [furniture('LEFT', 0, 0), furniture('LEFT2', 0, 3000), furniture('RIGHT', 3500, 0)],
    facilities: [], obstacles: [], regions: [],
    channels: [{ id: 'C1', orientation: 'vertical', rect: { x: 2000, y: 0, w: 900, h: 8000 } }],
    selection: selection({ channelIds: ['C1'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 1, '单选通道只显示最近 1 个')
  assert.equal(labels[0].kind, 'furniture', '最近的是家具')
  close(labels[0].distanceMm, 600, '右侧家具净距')
}

// 7. 隐藏的设施/布置区不参与测量；线型设施没有占地环。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0)],
    facilities: [facility('HIDDEN', 0, 1200, 300, 300, { visible: false }), { facilityId: 'LINE', kind: 'SKIRTING', spaceId: 'ROOM-1', shape: 'polyline', pointsMm: [[0, 0], [1000, 0]], visible: true }],
    obstacles: [], regions: [region('HIDDEN-R', 0, 2000, 1000, 1000, { visible: false })], channels: [],
    selection: selection({ furnitureIds: ['F1'] }),
  }
  const labels = selectionMeasurements(input)
  assert.equal(labels.length, 0, '无可测对象')
  const targets = collectMeasureTargets(input)
  assert.equal(targets.length, 1, '只剩家具目标')
}

// 8. 家具压住建筑标注：距离为 0，文字仍可读。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0)],
    facilities: [], obstacles: [obstacle('O1', 600, 100, 600, 600)], regions: [], channels: [],
    selection: selection({ furnitureIds: ['F1'] }),
  }
  const label = find(selectionMeasurements(input), 'obstacle')
  assert.equal(label.distanceMm, 0)
  assert.deepEqual(label.from, label.to)
  assert.equal(label.text, '柱 0 mm')
}

// 9. 窗（线性 1mm 标注带）按建筑标注参与测量。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0)],
    facilities: [], obstacles: [{ id: 'W1', label: '窗', x: 0, y: 900, w: 1200, h: 1 }], regions: [], channels: [],
    selection: selection({ furnitureIds: ['F1'] }),
  }
  const label = find(selectionMeasurements(input), 'obstacle')
  close(label.distanceMm, 300, '窗线净距')
  assert.equal(label.label, '窗')
}

// 10. 未选中任何对象时不输出标注。
{
  const input = {
    zone, furniture: [furniture('F1', 0, 0)], facilities: [], obstacles: [], regions: [], channels: [],
    selection: selection(),
  }
  assert.deepEqual(selectionMeasurements(input), [])
}

// 11. 持久连线标注：两个对象间的净距，端点缺失时隐藏；家具对显示「组内」。
{
  const input = {
    zone,
    furniture: [furniture('F1', 0, 0), furniture('F2', 2000, 0)],
    facilities: [], obstacles: [obstacle('O1', 3000, 0, 600, 600)], regions: [], channels: [],
    selection: selection(),
  }
  const targets = collectMeasureTargets(input)
  const labels = linkAnnotationLabels([
    { id: 'L1', fromKind: 'furniture', fromId: 'F1', toKind: 'obstacle', toId: 'O1' },
    { id: 'L2', fromKind: 'furniture', fromId: 'F1', toKind: 'furniture', toId: 'F2' },
    { id: 'L3', fromKind: 'furniture', fromId: 'F1', toKind: 'region', toId: 'MISSING' },
  ], targets)
  assert.equal(labels.length, 2, '端点缺失的连线被隐藏')
  const column = labels.find(label => label.id === 'L1')
  close(column.distanceMm, 1800, '柱与家具净距')
  assert.equal(column.text, '家具–柱 1,800 mm')
  const pair = labels.find(label => label.id === 'L2')
  close(pair.distanceMm, 800, '家具对净距')
  assert.equal(pair.label, '组内')
}

console.log('object-measurements: 全部通过')
