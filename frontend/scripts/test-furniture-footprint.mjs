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
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'),
      spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const { furnitureFootprintRects, footprintsOverlap } = await import(
  await load(new URL('../app/utils/furnitureFootprint.ts', import.meta.url)))
const { furnitureIntersects } = await import(await load(new URL('../app/utils/meetingFurnitureCollision.ts', import.meta.url)))

function rect(actual, expected, message) {
  const keys = ['x', 'y', 'w', 'h']
  for (const key of keys) {
    assert.ok(Math.abs(actual[key] - expected[key]) < 0.01, `${message}: ${key} 期望 ${expected[key]}，实际 ${actual[key]}`)
  }
}

const lDesk = {
  id: 'L', kind: 'furniture', zoneId: 'R', productId: '', x: 1000, y: 1000, w: 1400, h: 1400,
  rotation: 0, wingWidthMm: 550, furnitureTemplateId: 'desk-l',
}
const chair = { id: 'C', kind: 'furniture', zoneId: 'R', productId: '', x: 1150, y: 1750, w: 550, h: 580, rotation: 0, furnitureTemplateId: 'chair-office' }

// L 桌 = 主台面 + 右侧翼；主台面深度 min(h*0.48, 650)
const blocks = furnitureFootprintRects(lDesk)
assert.equal(blocks.length, 2)
rect(blocks[0], { x: 1000, y: 1000, w: 1400, h: 650 }, '主台面')
rect(blocks[1], { x: 1850, y: 1650, w: 550, h: 750 }, '侧翼')

// 内角（主台面下方、侧翼左侧）可放椅子
assert.equal(footprintsOverlap(lDesk, chair), false, '内角不应判为重叠')
// 压到侧翼上仍判重叠
assert.equal(footprintsOverlap(lDesk, { ...chair, x: 1900 }), true, '侧翼应判为重叠')
// 压到主台面上仍判重叠
assert.equal(footprintsOverlap(lDesk, { ...chair, y: 1100 }), true, '主台面应判为重叠')

// 普通桌与自定义模块仍是单块
assert.equal(furnitureFootprintRects({ ...lDesk, furnitureTemplateId: 'desk-straight' }).length, 1)
assert.equal(furnitureFootprintRects({ ...lDesk, furnitureTemplateId: 'custom-x', moduleSnapshot: { kind: 'other' } }).length, 1)
// 缺少翼宽时回退单块，不影响旧数据
assert.equal(furnitureFootprintRects({ ...lDesk, wingWidthMm: 0 }).length, 1)

// 镜像：侧翼换到左侧
rect(furnitureFootprintRects({ ...lDesk, mirrorX: true })[1], { x: 1000, y: 1650, w: 550, h: 750 }, '水平镜像侧翼')
// 垂直镜像：主台面换到底侧、右侧翼换到上侧
const verticalBlocks = furnitureFootprintRects({ ...lDesk, mirrorY: true })
rect(verticalBlocks[0], { x: 1000, y: 1750, w: 1400, h: 650 }, '垂直镜像主台面')
rect(verticalBlocks[1], { x: 1850, y: 1000, w: 550, h: 750 }, '垂直镜像侧翼')

// 旋转 90°：内角跟着转到左上，仍可放椅子
const rotated = { ...lDesk, rotation: 90 }
const rotatedBlocks = furnitureFootprintRects(rotated)
assert.equal(rotatedBlocks.length, 2)
rect(rotatedBlocks[0], { x: 1750, y: 1000, w: 650, h: 1400 }, '旋转主台面')
rect(rotatedBlocks[1], { x: 1000, y: 1850, w: 750, h: 550 }, '旋转侧翼')
assert.equal(footprintsOverlap(rotated, { ...chair, x: 1100, y: 1200 }), false, '旋转后内角不应重叠')
assert.equal(footprintsOverlap(rotated, { ...chair, x: 1200, y: 2000 }), true, '旋转后侧翼应重叠')

const videoTable = { ...lDesk, furnitureTemplateId: 'table-meeting-video-v', w: 5000, h: 2000 }
const northSeat = { ...chair, x: 3350, y: 1050, w: 300, h: 300 }
const southSeat = { ...northSeat, y: 2650 }
assert.equal(furnitureIntersects(videoTable, northSeat), false, 'V 桌开口内可放椅子')
assert.equal(furnitureIntersects(videoTable, southSeat), true, 'V 桌顶角有实际占地')
assert.equal(furnitureIntersects({ ...videoTable, mirrorY: true }, northSeat), true, '纵向镜像后顶角移到北侧')
assert.equal(furnitureIntersects({ ...videoTable, mirrorY: true }, southSeat), false, '纵向镜像后南侧变为空位')
const rotatedNorthSeat = { ...northSeat, x: 4200, y: 1850 }
assert.equal(furnitureIntersects({ ...videoTable, rotation: 90 }, rotatedNorthSeat), false)
assert.equal(furnitureIntersects({ ...videoTable, rotation: 90, mirrorY: true }, rotatedNorthSeat), true, '先沿局部轴镜像，再绕中心旋转')

const yDesk = { ...lDesk, x: 0, y: 0, w: 2312, h: 2010, furnitureTemplateId: 'desk-y-desk-only', rotation: 0 }
const { furnitureFootprintRings } = await import(await load(new URL('../app/utils/furnitureFootprint.ts', import.meta.url)))
assert.ok(furnitureFootprintRings(yDesk).length >= 10, 'Y 桌使用实际凹轮廓凸分解')
assert.equal(footprintsOverlap(yDesk, { ...chair, x: 0, y: 0, w: 80, h: 80 }), false, 'Y 桌外包角部空白不判重叠')
assert.equal(footprintsOverlap(yDesk, { ...chair, x: 1050, y: 900, w: 120, h: 120 }), true, 'Y 桌中心实体判重叠')
assert.ok(furnitureFootprintRings({ ...yDesk, rotation: 37 }).length >= 10, '任意角度保留 Y 形轮廓')

const { workstationSeatGeometries } = await import(await load(new URL('../app/utils/furniture3d/workstationSeating.ts', import.meta.url)))
for (const [templateId, width, kind] of [['desk-four-hidden-desk-only', 2400, 'four-desk'], ['desk-four-open-desk-only', 2800, 'four-desk'], ['desk-pair-desk-only', 1200, 'pair-desk']]) {
  const fourDesk = { ...lDesk, x: 0, y: 0, w: width, h: 1200, furnitureTemplateId: templateId, rotation: 0 }
  assert.deepEqual(furnitureFootprintRings(fourDesk), [[[0, 0], [width, 0], [width, 1200], [0, 1200]]], `${templateId} 占满整块矩形`)
  assert.equal(footprintsOverlap(fourDesk, { ...chair, x: width - 100, y: 100, w: 80, h: 80 }), true, `${templateId} 角部为实体`)
  assert.equal(footprintsOverlap(fourDesk, { ...chair, x: width, y: 0, w: 80, h: 80 }), false, `${templateId} 仅接触边不算重叠`)
  const seatCount = kind === 'four-desk' ? 4 : 2
  const seats = workstationSeatGeometries({ w: width, h: 1200, furnitureTemplateId: templateId.replace('-desk-only', '') }, kind)
  assert.equal(seats.length, seatCount, `${templateId} 配椅数量`)
  assert.deepEqual(seats.map(seat => seat.mirrorY), Array.from({ length: seatCount }, (_, index) => index % 2 === 0), '上侧椅背朝外、下侧椅背朝外')
}
const pairSeats = workstationSeatGeometries({ w: 1200, h: 1200, furnitureTemplateId: 'desk-pair' }, 'pair-desk')
assert.deepEqual(pairSeats.map(seat => seat.cx), [456, 456], '对桌前后各一把椅居中在左侧台面区域，避开右侧柜体')

const lPairDesk = { ...lDesk, x: 0, y: 0, w: 1400, h: 2800, furnitureTemplateId: 'desk-l-pair-desk-only', rotation: 0 }
const ringBounds = ring => {
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
const lPairRings = furnitureFootprintRings(lPairDesk)
assert.equal(lPairRings.length, 2, 'L 型对桌按左通长 + 右中段两块判定')
rect(ringBounds(lPairRings[0]), { x: 0, y: 0, w: 550, h: 2800 }, 'L 型对桌左侧通长台面')
rect(ringBounds(lPairRings[1]), { x: 550, y: 750, w: 850, h: 1300 }, 'L 型对桌右侧中段台面')
assert.equal(footprintsOverlap(lPairDesk, { ...chair, x: 1000, y: 100, w: 200, h: 200 }), false, 'L 型对桌右上缺口可放椅子')
assert.equal(footprintsOverlap(lPairDesk, { ...chair, x: 1000, y: 1000, w: 200, h: 200 }), true, 'L 型对桌中段实体判重叠')
const lPairSeats = workstationSeatGeometries({ w: 1400, h: 2800, furnitureTemplateId: 'desk-l-pair' }, 'pair-desk')
assert.equal(lPairSeats.length, 2, 'L 型对桌配 2 把椅')
assert.deepEqual(lPairSeats.map(seat => seat.cy), [375, 2425], 'L 型对桌上下两把椅分别落在右上/右下缺口')
assert.deepEqual(lPairSeats.map(seat => seat.mirrorY), [true, false], 'L 型对桌上下椅朝向相反')
const resizedLPair = { ...lPairDesk, h: 1600 }
const edgeCabinet = { ...chair, furnitureTemplateId: 'cabinet-low', x: 400, y: 100, w: 250, h: 200 }
assert.equal(footprintsOverlap(resizedLPair, edgeCabinet), false, '改尺寸后允许柜体贴 400 mm 侧翼边缘')
assert.equal(footprintsOverlap(resizedLPair, { ...edgeCabinet, x: 399 }), true, '改尺寸后拒绝柜体进入 1 mm')
assert.deepEqual(workstationSeatGeometries(resizedLPair, 'pair-desk').map(seat => seat.wing), [400, 400])
const lPairRowDesk = { ...lPairDesk, w: 2800, h: 1400 }
const lPairRowRings = furnitureFootprintRings(lPairRowDesk)
assert.equal(lPairRowRings.length, 2, '横向 L 型对桌按顶部通长 + 中央翼板两块判定')
rect(ringBounds(lPairRowRings[0]), { x: 0, y: 0, w: 2800, h: 650 }, '横向 L 型对桌顶部通长台面')
rect(ringBounds(lPairRowRings[1]), { x: 850, y: 650, w: 1100, h: 750 }, '横向 L 型对桌中央翼板')
assert.equal(footprintsOverlap(lPairRowDesk, { ...chair, x: 100, y: 900, w: 200, h: 200 }), false, '横向 L 型对桌左下缺口可放椅子')
assert.equal(footprintsOverlap(lPairRowDesk, { ...chair, x: 1200, y: 900, w: 200, h: 200 }), true, '横向 L 型对桌中央翼板判重叠')
const lPairRowSeats = workstationSeatGeometries({ w: 2800, h: 1400, furnitureTemplateId: 'desk-l-pair' }, 'pair-desk')
assert.equal(lPairRowSeats.length, 2, '横向 L 型对桌配 2 把椅')
assert.deepEqual(lPairRowSeats.map(seat => seat.cx), [357, 2443], '横向 L 型对桌左右各一把椅落在顶部台面下方')
assert.deepEqual(lPairRowSeats.map(seat => seat.cy), [1025, 1025])
assert.deepEqual(lPairRowSeats.map(seat => seat.mirrorY), [false, false])


console.log('furniture-footprint: all assertions passed')
