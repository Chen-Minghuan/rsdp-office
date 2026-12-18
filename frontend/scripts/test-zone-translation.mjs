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
const { detectTranslation, translateZonePatch, shiftZoneOwnedObjects, zoneHasContent } = await import(await load(new URL('../app/utils/spatial/zoneTranslation.ts', import.meta.url)))

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message || ''} expected ${expected}, got ${actual}`)

// 1. 纯平移识别：只有全部顶点同位移才算平移。
const ring = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]
assert.deepEqual(detectTranslation(ring, ring.map(([x, y]) => [x + 300, y - 200])), { dx: 300, dy: -200 })
assert.equal(detectTranslation(ring, [[0, 0], [4100, 0], [4100, 3000], [0, 3000]]), null, '缩放不是平移')
assert.equal(detectTranslation(ring, [[0, 0], [4000, 0], [4000, 3000], [0, 3100]]), null, '单顶点编辑不是平移')
assert.equal(detectTranslation(ring, [[0, 0], [4000, 0], [4000, 3000], [0, 3000]]), null, '未移动不触发内容平移')
assert.equal(detectTranslation(ring, ring.slice(0, 3)), null)
assert.equal(detectTranslation(undefined, ring), null)
assert.deepEqual(detectTranslation(ring, ring.map(([x, y], index) => [x + 300 + (index === 1 ? 5e-7 : 0), y])), { dx: 300, dy: 0 }, '1e-6 内仅吸收浮点误差')
assert.equal(detectTranslation(ring, ring.map(([x, y], index) => [x + 300 + (index === 1 ? 2e-6 : 0), y])), null, '超过坐标浮点容差的顶点差异不是纯平移')

// 2. 毫米空间：画布 Y 向下，障碍/布置区/设施为 WORLD_MM Y 向上。
const mmZone = {
  id: 'Z1', kind: 'zone', reviewUnit: 'mm', name: '办公区', zoneType: 'OPEN_OFFICE', seats: 0, note: '', tone: 'blue',
  x: 0, y: 0, w: 4000, h: 3000, actualWidthMm: 4000, actualDepthMm: 3000,
  polygon: ring, sourcePolygon: ring,
  obstacles: [
    { obstacleId: 'O-NO', kind: 'NO_PLACEMENT', spaceId: 'Z1', excludesFloorArea: false,
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[1000, -500], [2000, -500], [2000, -1000], [1000, -1000]], outerVertexIds: ['a', 'b', 'c', 'd'], holes: [], holeVertexIds: [] } },
    { obstacleId: 'O-WIN', kind: 'WINDOW', spaceId: 'Z1', excludesFloorArea: false,
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[0, 0], [500, 0], [500, 1], [0, 1]], outerVertexIds: [], holes: [], holeVertexIds: [] } },
    { obstacleId: 'O-DOOR', kind: 'DOOR_CLEARANCE', spaceId: 'Z1', excludesFloorArea: false,
      geometry: { type: 'POLYGON', coordinateSystem: 'WORLD_MM', outer: [[300, -300], [800, -300], [300, -800]], outerVertexIds: [], holes: [], holeVertexIds: [] } },
  ],
  layoutRegions: [
    { regionId: 'R1', spaceId: 'Z1', name: '泡泡图 1', shape: 'ellipse', polygonMm: [[500, -200], [1500, -200], [1500, -800], [500, -800]], ellipseBoundsMm: [[500, -200], [1500, -200], [1500, -800], [500, -800]], isPrimary: true, visible: true, enabled: true, wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 200 }] },
  ],
  facilities: [
    { facilityId: 'F1', kind: 'POWER_OUTLET', spaceId: 'Z1', shape: 'polygon', pointsMm: [[100, -100], [250, -100], [250, -250], [100, -250]], visible: true },
    { facilityId: 'F2', kind: 'SKIRTING', spaceId: 'Z1', shape: 'polyline', pointsMm: [[0, -10], [4000, -10]], visible: true },
  ],
  layoutPreferences: {
    strategy: 'template', targetSeats: 4, includeChairs: true, resizeMeetingTable: false, seatClearanceMm: 560,
    channels: [
      { id: 'CV', orientation: 'vertical', offsetMm: 1000, widthMm: 900, clearanceMm: 100, startMm: 100, endMm: 2900 },
      { id: 'CH', orientation: 'horizontal', offsetMm: 500, widthMm: 900 },
    ],
  },
  measureLinks: [
    { id: 'L1', fromKind: 'point', fromId: 'p', fromPoint: [10, 20], toKind: 'wall', toId: 'w' },
    { id: 'L2', fromKind: 'furniture', fromId: 'f1', toKind: 'facility', toId: 'F1' },
  ],
}
const dx = 300, dy = 200
const mmPatch = translateZonePatch(mmZone, dx, dy)
assert.deepEqual(mmPatch.polygon, ring.map(([x, y]) => [x + dx, y + dy]))
assert.deepEqual([mmPatch.x, mmPatch.y, mmPatch.w, mmPatch.h], [dx, dy, 4000, 3000])
assert.equal(mmPatch.actualWidthMm, 4000)
assert.equal(mmPatch.actualDepthMm, 3000)
assert.equal(mmPatch.geometrySource, 'manual_geometry')
// 障碍（禁放区/窗/门洞）世界 Y 向上：画布下移 dy → 世界 y 减 dy。
const noPlacement = mmPatch.obstacles.find(item => item.obstacleId === 'O-NO')
assert.deepEqual(noPlacement.geometry.outer, [[1300, -700], [2300, -700], [2300, -1200], [1300, -1200]])
assert.deepEqual(noPlacement.geometry.outerVertexIds, ['a', 'b', 'c', 'd'])
assert.deepEqual(mmPatch.obstacles.find(item => item.obstacleId === 'O-WIN').geometry.outer, [[300, -200], [800, -200], [800, -199], [300, -199]])
assert.deepEqual(mmPatch.obstacles.find(item => item.obstacleId === 'O-DOOR').geometry.outer, [[600, -500], [1100, -500], [600, -1000]])
// 布置区（含椭圆控制框）随平移，墙距量测保留。
assert.deepEqual(mmPatch.layoutRegions[0].polygonMm, [[800, -400], [1800, -400], [1800, -1000], [800, -1000]])
assert.deepEqual(mmPatch.layoutRegions[0].ellipseBoundsMm, [[800, -400], [1800, -400], [1800, -1000], [800, -1000]])
assert.deepEqual(mmPatch.layoutRegions[0].wallOffsetsMm, [{ edgeIndex: 0, distanceMm: 200 }])
// 设施多边形与线型点位随平移。
assert.deepEqual(mmPatch.facilities[0].pointsMm, [[400, -300], [550, -300], [550, -450], [400, -450]])
assert.deepEqual(mmPatch.facilities[1].pointsMm, [[300, -210], [4300, -210]])
// 通道：纵向 offset 随 x，起止随 y；横向 offset 随 y，缺省端点保持贯通。
assert.equal(mmPatch.layoutPreferences.targetSeats, 4)
const vertical = mmPatch.layoutPreferences.channels.find(c => c.id === 'CV')
assert.equal(vertical.offsetMm, 1300)
assert.equal(vertical.startMm, 300)
assert.equal(vertical.endMm, 3100)
assert.equal(vertical.clearanceMm, 100)
const horizontal = mmPatch.layoutPreferences.channels.find(c => c.id === 'CH')
assert.equal(horizontal.offsetMm, 700)
assert.equal(horizontal.startMm, undefined)
assert.equal(horizontal.endMm, undefined)
// 测距自由点平移，对象引用不变；原始识别轮廓保持不变；原对象未被就地修改。
assert.deepEqual(mmPatch.measureLinks[0].fromPoint, [310, 220])
assert.deepEqual(mmPatch.measureLinks[1], mmZone.measureLinks[1])
assert.deepEqual(mmZone.polygon, ring)
assert.deepEqual(mmZone.obstacles[0].geometry.outer[0], [1000, -500])
assert.equal(mmZone.layoutPreferences.channels[0].offsetMm, 1000)

// 3. 源单位空间：与画布同向（factor=1），所有内容直接加 (dx, dy)。
const sourceZone = {
  id: 'Z2', kind: 'zone', reviewUnit: 'source',
  polygon: [[0, 0], [100, 0], [100, 50], [0, 50]], x: 0, y: 0, w: 100, h: 50,
  obstacles: [{ obstacleId: 'O', kind: 'COLUMN', spaceId: 'Z2', excludesFloorArea: true,
    geometry: { type: 'POLYGON', coordinateSystem: 'SOURCE_PAGE', outer: [[10, 10], [20, 10], [20, 20]], outerVertexIds: [], holes: [], holeVertexIds: [] } }],
  layoutRegions: [{ regionId: 'R', spaceId: 'Z2', name: '区域', polygonMm: [[5, 5], [15, 5], [15, 15]], isPrimary: true, visible: true, enabled: true }],
  facilities: [{ facilityId: 'F', kind: 'ELECTRICAL_BOX', spaceId: 'Z2', shape: 'point', pointsMm: [[30, 40]], visible: true }],
}
const sourcePatch = translateZonePatch(sourceZone, 10, -5)
assert.deepEqual(sourcePatch.obstacles[0].geometry.outer, [[20, 5], [30, 5], [30, 15]])
assert.deepEqual(sourcePatch.layoutRegions[0].polygonMm, [[15, 0], [25, 0], [25, 10]])
assert.deepEqual(sourcePatch.facilities[0].pointsMm, [[40, 35]])
assert.equal(sourcePatch.actualWidthMm, undefined)

// 4. 归属对象（家具含商品引用、批注/箭头/参考图）同位移；其他空间对象保持原引用。
const productSelection = { productId: 'P1', variantId: 'V1', cartLineId: 'C1', sourceCanvasRevision: 3 }
const furniture = { id: 'f1', kind: 'furniture', zoneId: 'Z1', x: 100, y: 200, w: 1200, h: 600, rotation: 90, productId: 'P1', productSelection, layoutConfirmed: true }
const otherFurniture = { id: 'f2', kind: 'furniture', zoneId: 'Z2', x: 1, y: 2, w: 10, h: 10, rotation: 0, productId: 'P2' }
const note = { id: 'n1', kind: 'note', zoneId: 'Z1', x: 5, y: 6, text: '备注' }
const arrow = { id: 'a1', kind: 'arrow', zoneId: 'Z1', x: 1, y: 2, x2: 30, y2: 40 }
const reference = { id: 'r1', kind: 'reference', zoneId: 'Z1', x: 7, y: 8, caption: '参考' }
const freeNote = { id: 'n2', kind: 'note', x: 9, y: 9, text: '无归属' }
const zoneObject = mmZone
const objects = [zoneObject, furniture, otherFurniture, note, arrow, reference, freeNote]
const shifted = shiftZoneOwnedObjects(objects, 'Z1', dx, dy)
assert.equal(shifted[0], zoneObject, '空间对象本身由补丁更新')
assert.deepEqual({ ...shifted[1], x: 0, y: 0 }, { ...furniture, x: 0, y: 0 })
assert.deepEqual([shifted[1].x, shifted[1].y], [400, 400])
assert.equal(shifted[1].productSelection, productSelection, '商品绑定随家具原样保留')
assert.equal(shifted[1].productId, 'P1')
assert.equal(shifted[1].rotation, 90)
assert.equal(shifted[1].w, 1200)
assert.equal(shifted[2], otherFurniture, '其他空间家具不变')
assert.deepEqual([shifted[3].x, shifted[3].y], [305, 206])
assert.deepEqual([shifted[4].x, shifted[4].y, shifted[4].x2, shifted[4].y2], [301, 202, 330, 240])
assert.deepEqual([shifted[5].x, shifted[5].y], [307, 208])
assert.equal(shifted[6], freeNote, '无所属批注不变')
assert.equal(objects[1], furniture, '原对象数组不就地修改')

// 5. 空间是否有挂载内容：决定整体拖动期间是否抑制空间列表的临时警告。
const emptyZone = { id: 'Z3', kind: 'zone', polygon: ring, x: 0, y: 0, w: 4000, h: 3000 }
assert.equal(zoneHasContent(emptyZone, [emptyZone, furniture, otherFurniture]), false, '无内容空间不抑制')
assert.equal(zoneHasContent({ ...emptyZone, obstacles: [] }, [{ id: 'f0', kind: 'furniture', zoneId: 'Z1', x: 0, y: 0 }]), false, '其他空间内容不属于当前空间')
assert.equal(zoneHasContent(emptyZone, [emptyZone, { ...furniture, zoneId: 'Z3' }]), true, '归属家具算内容')
assert.equal(zoneHasContent(mmZone, []), true, '障碍/布置区/设施/通道算内容')
assert.equal(zoneHasContent({ ...emptyZone, facilities: [{ facilityId: 'F9' }] }, []), true, '设施算内容')
assert.equal(zoneHasContent({ ...emptyZone, measureLinks: [{ id: 'L9' }] }, []), true, '测距算内容')

console.log('zone translation tests passed')
