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

const { officeLayoutClearances, wallClearanceMoveDelta, exactWallClearanceMove } = await import(await load(new URL('../app/utils/officeDimensionAnnotations.ts', import.meta.url)))
const { doorOnWall, doorOpeningOnWall, windowOnWall, doubleDoorOnWall, doubleDoorParts, moveDoubleDoorOnWall, resizeDoubleDoor, flipDoubleDoorSide, swapDoubleDoorLeaves, slidingDoorOnWall, slidingDoorParts, moveSlidingDoorOnWall, resizeSlidingDoor, flipSlidingDoorSide, zoneLayoutExclusions, wallObstacleDistances, moveWallObstacleByDistance } = await import(await load(new URL('../app/utils/spatial/obstacles.ts', import.meta.url)))
const { zoneGeometryProblem } = await import(await load(new URL('../app/utils/spatial/review.ts', import.meta.url)))
const { channelEgressIssues } = await import(await load(new URL('../app/utils/channelEgress.ts', import.meta.url)))

function approx(actual, expected, message, tol = 0.5) {
  assert.ok(Math.abs(actual - expected) <= tol, `${message}: expected ${expected}, got ${actual}`)
}

// 1. Feature 1: wallClearanceMoveDelta invalid & valid cases
assert.equal(wallClearanceMoveDelta({ id: 'group-1', kind: 'group', distanceMm: 500 }, 300), null, 'group clearance is ignored')
assert.equal(wallClearanceMoveDelta({ id: 'top', kind: 'wall', distanceMm: 500 }, -1), null, 'negative target rejected')
assert.equal(wallClearanceMoveDelta({ id: 'top', kind: 'wall', distanceMm: 500 }, Number.NaN), null, 'NaN target rejected')
assert.equal(wallClearanceMoveDelta({ id: 'unknown', kind: 'wall', distanceMm: 500 }, 100), null, 'unknown side rejected')

assert.deepEqual(wallClearanceMoveDelta({ id: 'left', kind: 'wall', distanceMm: 500 }, 200), { dx: -300, dy: 0 })
assert.deepEqual(wallClearanceMoveDelta({ id: 'right', kind: 'wall', distanceMm: 500 }, 200), { dx: 300, dy: 0 })
assert.deepEqual(wallClearanceMoveDelta({ id: 'top', kind: 'wall', distanceMm: 500 }, 800), { dx: 0, dy: 300 })
assert.deepEqual(wallClearanceMoveDelta({ id: 'bottom', kind: 'wall', distanceMm: 542 }, 300), { dx: 0, dy: 242 })

// Round-trip on rectangular room
const rectZone = {
  id: 'Z-RECT',
  kind: 'zone',
  reviewUnit: 'mm',
  x: 0,
  y: 0,
  w: 6000,
  h: 4000,
  polygon: [[0, 0], [6000, 0], [6000, 4000], [0, 4000]],
  obstacles: [],
}
const desk = { id: 'D1', zoneId: 'Z-RECT', kind: 'furniture', x: 1000, y: 800, w: 1400, h: 700, rotation: 0 }
const rectClearances = officeLayoutClearances(rectZone, [desk]).filter(c => c.kind === 'wall')
for (const [side, target] of [['left', 400], ['right', 600], ['top', 300], ['bottom', 500]]) {
  const c = rectClearances.find(item => item.id === side)
  assert.ok(c, `missing ${side} clearance`)
  const delta = wallClearanceMoveDelta(c, target)
  const moved = { ...desk, x: desk.x + delta.dx, y: desk.y + delta.dy }
  const after = officeLayoutClearances(rectZone, [moved]).find(item => item.id === side)
  approx(after.distanceMm, target, `rect ${side} round-trip`)
}

// Round-trip on L-shaped room
const lZone = {
  id: 'Z-L',
  kind: 'zone',
  reviewUnit: 'mm',
  x: 0,
  y: 0,
  w: 6000,
  h: 5000,
  polygon: [[0, 0], [6000, 0], [6000, 2500], [3000, 2500], [3000, 5000], [0, 5000]],
  obstacles: [],
}
const lDesk = { id: 'D2', zoneId: 'Z-L', kind: 'furniture', x: 3500, y: 600, w: 1200, h: 700, rotation: 0 }
const lBottom = officeLayoutClearances(lZone, [lDesk]).find(c => c.id === 'bottom')
approx(lBottom.distanceMm, 1200, 'L-shape bottom clearance hits re-entrant wall at y=2500')
const lDelta = wallClearanceMoveDelta(lBottom, 250)
const lMoved = { ...lDesk, x: lDesk.x + lDelta.dx, y: lDesk.y + lDelta.dy }
approx(officeLayoutClearances(lZone, [lMoved]).find(c => c.id === 'bottom').distanceMm, 250, 'L-shape bottom round-trip')
assert.deepEqual(exactWallClearanceMove(lZone, [lDesk], 'bottom', 250), lDelta)
assert.equal(exactWallClearanceMove(lZone, [lDesk], 'bottom', 4600), null, '远端墙不应替代实际凹墙')

// 2. Feature 2: wallObstacleDistances & moveWallObstacleByDistance
// Horizontal top wall (world y=0, x from 0 to 6000)
const hDoor = doorOnWall(rectZone, { x: 1000, y: 0 }, { x: 1800, y: -800 }, 'DOOR-H')
assert.ok(hDoor, 'horizontal door created')
const hInfo = wallObstacleDistances(rectZone, hDoor)
assert.ok(hInfo, 'horizontal door wall distances computed')
approx(hInfo.wallLengthMm, 6000, 'hDoor wall length')
approx(hInfo.widthMm, 800, 'hDoor width')
approx(hInfo.startDistanceMm, 1000, 'hDoor start distance')
approx(hInfo.endDistanceMm, 4200, 'hDoor end distance')

const hMovedStart = moveWallObstacleByDistance(rectZone, hDoor, 'start', 350)
assert.ok(hMovedStart, 'move horizontal door by start distance')
const hMovedStartInfo = wallObstacleDistances(rectZone, hMovedStart)
approx(hMovedStartInfo.startDistanceMm, 350, 'hDoor moved start')
approx(hMovedStartInfo.widthMm, 800, 'hDoor width preserved')
approx(hMovedStartInfo.endDistanceMm, 4850, 'hDoor updated end')
const atCorner = moveWallObstacleByDistance(rectZone, hDoor, 'start', 0)
assert.ok(atCorner)
assert.equal(wallObstacleDistances(rectZone, atCorner).edgeIndex, hInfo.edgeIndex, '铰链贴墙角时保持门扇闭合边对应的墙')
const movedAgain = moveWallObstacleByDistance(rectZone, atCorner, 'start', 200)
assert.ok(movedAgain)
approx(wallObstacleDistances(rectZone, movedAgain).startDistanceMm, 200, '贴墙角后二次输入仍沿原墙')

const hMovedEnd = moveWallObstacleByDistance(rectZone, hMovedStart, 'end', 600)
assert.ok(hMovedEnd, 'move horizontal door by end distance')
const hMovedEndInfo = wallObstacleDistances(rectZone, hMovedEnd)
approx(hMovedEndInfo.endDistanceMm, 600, 'hDoor moved end')
approx(hMovedEndInfo.startDistanceMm, 4600, 'hDoor updated start')

// Out of bounds & negative rejection
assert.equal(moveWallObstacleByDistance(rectZone, hDoor, 'start', -10), null, 'negative wall distance rejected')
assert.equal(moveWallObstacleByDistance(rectZone, hDoor, 'start', 5250), null, 'overflowing start distance rejected')
assert.equal(moveWallObstacleByDistance(rectZone, hDoor, 'end', 5250), null, 'overflowing end distance rejected')

// Vertical wall (world x=0, y from -4000 to 0)
const vDoor = doorOnWall(rectZone, { x: 0, y: -1200 }, { x: 900, y: -2100 }, 'DOOR-V')
assert.ok(vDoor, 'vertical door created')
const vMoved = moveWallObstacleByDistance(rectZone, vDoor, 'start', 500)
assert.ok(vMoved, 'move vertical door by start distance')
const vInfo = wallObstacleDistances(rectZone, vMoved)
approx(vInfo.wallLengthMm, 4000, 'vDoor wall length')
approx(vInfo.startDistanceMm, 500, 'vDoor start')
approx(vInfo.widthMm, 900, 'vDoor width preserved')
approx(vInfo.endDistanceMm, 2600, 'vDoor end')

// Flipped door leaf (dragging opposite direction along top wall)
const flipDoor = doorOnWall(rectZone, { x: 2000, y: 0 }, { x: 1200, y: -800 }, 'DOOR-FLIP')
assert.ok(flipDoor, 'flipped door created')
const flipMoved = moveWallObstacleByDistance(rectZone, flipDoor, 'start', 150)
assert.ok(flipMoved, 'flipped door moved')
const flipInfo = wallObstacleDistances(rectZone, flipMoved)
approx(flipInfo.startDistanceMm, 150, 'flipped door start')
approx(flipInfo.widthMm, 800, 'flipped door width preserved')
approx(flipInfo.endDistanceMm, 5050, 'flipped door end')

// Slanted wall
const slantedZone = {
  id: 'Z-SLANT',
  kind: 'zone',
  reviewUnit: 'mm',
  x: 0,
  y: 0,
  w: 5000,
  h: 4000,
  polygon: [[0, 0], [3000, 0], [5000, 4000], [0, 4000]],
  obstacles: [],
}
// Slanted wall goes from (3000, 0) to (5000, -4000) in world Y-up, length = sqrt(2000^2+4000^2)
const slantLen = Math.hypot(2000, 4000)
const ux = 2000 / slantLen, uy = -4000 / slantLen
const sDoor = doorOnWall(slantedZone, { x: 3000 + ux * 1000, y: uy * 1000 }, { x: 3000 + ux * 1800 + uy * 800, y: uy * 1800 - ux * 800 }, 'DOOR-SLANT')
assert.ok(sDoor, 'slanted door created')
const sMoved = moveWallObstacleByDistance(slantedZone, sDoor, 'start', 700)
assert.ok(sMoved, 'slanted door moved')
const sInfo = wallObstacleDistances(slantedZone, sMoved)
approx(sInfo.wallLengthMm, slantLen, 'slanted wall length')
approx(sInfo.startDistanceMm, 700, 'slanted door start')
approx(sInfo.endDistanceMm, slantLen - 700 - sInfo.widthMm, 'slanted door end')

// Window conflict rejection for door
const win = windowOnWall(rectZone, { x: 3000, y: 0 }, { x: 4200, y: 0 }, 'WIN-1')
const zoneWithWin = { ...rectZone, obstacles: [win] }
const doorWithWin = doorOnWall(zoneWithWin, { x: 500, y: 0 }, { x: 1300, y: -800 }, 'DOOR-WIN')
assert.ok(doorWithWin, 'door created beside window')
assert.equal(moveWallObstacleByDistance(zoneWithWin, doorWithWin, 'start', 2800), null, 'door cannot slide into window')
const safeMoveWithWin = moveWallObstacleByDistance(zoneWithWin, doorWithWin, 'start', 2000)
assert.ok(safeMoveWithWin, 'door can slide near window without overlap')

// DOOR_OPENING & WINDOW exact positioning
const opening = doorOpeningOnWall(rectZone, { x: 1000, y: 0 }, { x: 2200, y: 0 }, 'OPEN-1')
assert.ok(opening, 'door opening created')
const openMoved = moveWallObstacleByDistance(rectZone, opening, 'end', 800)
assert.ok(openMoved, 'door opening moved by end distance')
const openInfo = wallObstacleDistances(rectZone, openMoved)
approx(openInfo.widthMm, 1200, 'door opening width preserved')
approx(openInfo.endDistanceMm, 800, 'door opening end')
approx(openInfo.startDistanceMm, 4000, 'door opening start')

const winMoved = moveWallObstacleByDistance(rectZone, win, 'start', 1500)
assert.ok(winMoved, 'window moved by start distance')
const winInfo = wallObstacleDistances(rectZone, winMoved)
approx(winInfo.widthMm, 1200, 'window width preserved')
approx(winInfo.startDistanceMm, 1500, 'window start')
approx(winInfo.endDistanceMm, 3300, 'window end')

// 3. Feature 3: SLIDING_DOOR geometry, clearance exclusion, resize, flip, wall distance move
const slide = slidingDoorOnWall(rectZone, { x: 1000, y: 0 }, { x: 2600, y: 0 }, 600, 'SLIDE-1')
assert.ok(slide, 'sliding door created on wall')
assert.equal(slide.kind, 'SLIDING_DOOR')
assert.equal(slide.excludesFloorArea, false)
const sParts = slidingDoorParts(slide)
approx(sParts.widthMm, 1600, 'sliding door width')
approx(sParts.depthMm, 600, 'sliding door default depth')
assert.equal(zoneLayoutExclusions({ ...rectZone, obstacles: [slide] }).length, 1, 'sliding door clearance zone is a hard furniture exclusion')

const slideInfo = wallObstacleDistances(rectZone, slide)
assert.ok(slideInfo, 'sliding door wall distances computed')
approx(slideInfo.widthMm, 1600, 'sliding door info width')
approx(slideInfo.startDistanceMm + slideInfo.widthMm + slideInfo.endDistanceMm, 6000, 'sliding door distances sum to wall length')

const slideMoved = moveWallObstacleByDistance(rectZone, slide, 'start', 400)
assert.ok(slideMoved, 'move sliding door by start distance')
const slideMovedInfo = wallObstacleDistances(rectZone, slideMoved)
approx(slideMovedInfo.startDistanceMm, 400, 'sliding door moved start')
approx(slideMovedInfo.widthMm, 1600, 'sliding door width preserved after wall move')
approx(slideMovedInfo.endDistanceMm, 4000, 'sliding door updated end')

const slideResized = resizeSlidingDoor(rectZone, slideMoved, 1800, 800)
assert.ok(slideResized, 'resize sliding door width and depth')
const slideResizedParts = slidingDoorParts(slideResized)
approx(slideResizedParts.widthMm, 1800, 'sliding door resized width')
approx(slideResizedParts.depthMm, 800, 'sliding door resized depth')

const slideFlipped = flipSlidingDoorSide(rectZone, slideResized)
assert.ok(slideFlipped, 'flip sliding door clearance side')
const slideFlippedParts = slidingDoorParts(slideFlipped)
approx(slideFlippedParts.ny, -slideResizedParts.ny, 'sliding door normal flipped')

const slideDragged = moveSlidingDoorOnWall(rectZone, slideResized, 500, 0)
assert.ok(slideDragged, 'drag sliding door along wall')
approx(slidingDoorParts(slideDragged).widthMm, 1800, 'sliding door dragged width preserved')
approx(slidingDoorParts(slideDragged).depthMm, 800, 'sliding door dragged depth preserved')

assert.equal(resizeSlidingDoor(rectZone, slide, 1600, 50), null, 'depth below minimum rejected')
assert.equal(resizeSlidingDoor(rectZone, slide, 1600, 6000), null, '净空不得穿过对面墙')
assert.equal(moveWallObstacleByDistance(rectZone, slide, 'start', 5000), null, 'overflowing sliding door wall distance rejected')

// 4. Plan A+C: DOUBLE_DOOR symmetric & asymmetric (子母门)
const dDoor = doubleDoorOnWall(rectZone, { x: 1000, y: 0 }, { x: 2600, y: 0 }, 0.5, 'DOUBLE-1')
assert.ok(dDoor, 'double door created on wall')
assert.equal(dDoor.kind, 'DOUBLE_DOOR')
assert.equal(dDoor.excludesFloorArea, false)
assert.equal(dDoor.geometry.outer.length, 35, 'double door uses 35-point strictly simple polygon')
const ddParts = doubleDoorParts(dDoor)
approx(ddParts.totalWidthMm, 1600, 'double door total width')
approx(ddParts.leftWidthMm, 800, 'double door left leaf width')
approx(ddParts.rightWidthMm, 800, 'double door right leaf width')
assert.equal(zoneLayoutExclusions({ ...rectZone, obstacles: [dDoor] }).length, 1, 'double door swing area is a hard furniture exclusion')

// Asymmetric 子母门 resize (900 + 500 = 1400)
const asym = resizeDoubleDoor(rectZone, dDoor, 900, 500)
assert.ok(asym, 'resize double door to asymmetric 子母门')
const asymParts = doubleDoorParts(asym)
approx(asymParts.leftWidthMm, 900, 'asym left leaf')
approx(asymParts.rightWidthMm, 500, 'asym right leaf')
approx(asymParts.totalWidthMm, 1400, 'asym total width')

const swapped = swapDoubleDoorLeaves(rectZone, asym)
assert.ok(swapped, 'swap double door leaves')
approx(doubleDoorParts(swapped).leftWidthMm, 500, 'swapped left leaf')
approx(doubleDoorParts(swapped).rightWidthMm, 900, 'swapped right leaf')

const ddFlipped = flipDoubleDoorSide(rectZone, swapped)
assert.ok(ddFlipped, 'flip double door side')
approx(doubleDoorParts(ddFlipped).ny, -doubleDoorParts(swapped).ny, 'double door normal flipped')

const ddMoved = moveWallObstacleByDistance(rectZone, swapped, 'start', 300)
assert.ok(ddMoved, 'move double door by wall distance')
const ddMovedInfo = wallObstacleDistances(rectZone, ddMoved)
approx(ddMovedInfo.startDistanceMm, 300, 'double door start distance updated')
approx(ddMovedInfo.widthMm, 1400, 'double door width preserved')
approx(ddMovedInfo.endDistanceMm, 4300, 'double door end distance updated')

const ddDragged = moveDoubleDoorOnWall(rectZone, ddMoved, 400, 0)
assert.ok(ddDragged, 'drag double door along wall')
approx(doubleDoorParts(ddDragged).leftWidthMm, 500, 'dragged left leaf preserved')
approx(doubleDoorParts(ddDragged).rightWidthMm, 900, 'dragged right leaf preserved')

assert.equal(resizeDoubleDoor(rectZone, dDoor, 50, 800), null, 'leaf width below minimum rejected')
assert.equal(moveWallObstacleByDistance(rectZone, dDoor, 'start', 5000), null, 'overflowing double door wall distance rejected')

// 5. RED test: asymmetric DOUBLE_DOOR orientation preservation on moveWallObstacleByDistance
// Top wall of rectZone is normalized CCW: (6000,0) -> (0,0). Dragging left-to-right (1000 -> 2400)
// puts the 900mm primary leaf on the smaller-X side (x=1000) and the 500mm leaf on the larger-X side (x=2400).
const asymTop = doubleDoorOnWall(rectZone, { x: 1000, y: 0 }, { x: 2400, y: 0 }, 900 / 1400, 'DOUBLE-ASYM-DIR')
assert.ok(asymTop, 'asymmetric double door created left-to-right on top wall')
const asymTopBefore = doubleDoorParts(asymTop)
assert.ok(asymTopBefore.wallStart[0] < asymTopBefore.wallEnd[0], 'initial 900mm leaf is on smaller-X side')
approx(asymTopBefore.leftWidthMm, 900, 'initial left leaf 900mm')
approx(asymTopBefore.rightWidthMm, 500, 'initial right leaf 500mm')
const asymTopMoved = moveWallObstacleByDistance(rectZone, asymTop, 'start', 500)
assert.ok(asymTopMoved, 'asymmetric double door moved by start distance')
const asymTopAfter = doubleDoorParts(asymTopMoved)
assert.ok(asymTopAfter.wallStart[0] < asymTopAfter.wallEnd[0], '900mm leaf must stay on smaller-X side after wall-distance move')
approx(asymTopAfter.leftWidthMm, 900, 'moved left leaf remains 900mm')
approx(asymTopAfter.rightWidthMm, 500, 'moved right leaf remains 500mm')

// 6. Edge cases: Feature 1 multi-furniture group, 0mm target, Infinity rejection
assert.equal(wallClearanceMoveDelta({ id: 'top', kind: 'wall', distanceMm: 500 }, Number.POSITIVE_INFINITY), null, 'Infinity target rejected')
assert.deepEqual(wallClearanceMoveDelta({ id: 'left', kind: 'wall', distanceMm: 500 }, 0), { dx: -500, dy: 0 }, '0mm target allowed')
const groupDesks = [
  { id: 'G1', zoneId: 'Z-RECT', kind: 'furniture', x: 800, y: 600, w: 1200, h: 600, rotation: 0 },
  { id: 'G2', zoneId: 'Z-RECT', kind: 'furniture', x: 2400, y: 1200, w: 1200, h: 600, rotation: 0 },
]
const groupRight = officeLayoutClearances(rectZone, groupDesks).find(c => c.id === 'right')
approx(groupRight.distanceMm, 2400, 'group right clearance from G2')
const groupDelta = wallClearanceMoveDelta(groupRight, 400)
const movedGroup = groupDesks.map(d => ({ ...d, x: d.x + groupDelta.dx, y: d.y + groupDelta.dy }))
approx(officeLayoutClearances(rectZone, movedGroup).find(c => c.id === 'right').distanceMm, 400, 'group right clearance round-trip')

// 7. Edge cases: Feature 2 DOUBLE_DOOR / SLIDING_DOOR window conflict rejection
assert.equal(moveWallObstacleByDistance(zoneWithWin, dDoor, 'start', 2000), null, 'double door cannot slide into window')
assert.equal(moveWallObstacleByDistance(zoneWithWin, slide, 'start', 2000), null, 'sliding door cannot slide into window')

// 8. Edge cases: Feature 3 unattached-to-wall rejection in zoneGeometryProblem & channelEgressIssues passability
const unattachedDouble = {
  obstacleId: 'DD-FREE', kind: 'DOUBLE_DOOR', spaceId: rectZone.id, excludesFloorArea: false,
  geometry: {
    type: 'POLYGON', coordinateSystem: 'WORLD_MM',
    outer: [[2000, 500], [2000, 1100], [2600, 1100], [2600, 501], [3200, 1100], [3200, 500]],
    outerVertexIds: ['D0', 'D1', 'D2', 'D3', 'D4', 'D5'], holes: [], holeVertexIds: [],
  },
}
assert.equal(zoneGeometryProblem({ ...rectZone, obstacles: [unattachedDouble] }), '双开门未贴附所属空间墙线，请调整')

const unattachedSliding = {
  obstacleId: 'SD-FREE', kind: 'SLIDING_DOOR', spaceId: rectZone.id, excludesFloorArea: false,
  geometry: {
    type: 'POLYGON', coordinateSystem: 'WORLD_MM',
    outer: [[2000, 500], [3600, 500], [3600, 1100], [2000, 1100]],
    outerVertexIds: ['S0', 'S1', 'S2', 'S3'], holes: [], holeVertexIds: [],
  },
}
assert.equal(zoneGeometryProblem({ ...rectZone, obstacles: [unattachedSliding] }), '推拉门未贴附所属空间墙线，请调整')

// Egress channel touching a DOOR_CLEARANCE should NOT be reported as blocked by DOUBLE_DOOR / SLIDING_DOOR
const egressDoor = doorOnWall(rectZone, { x: 2500, y: 0 }, { x: 3400, y: -900 }, 'EGRESS-DOOR')
const egressDouble = doubleDoorOnWall(rectZone, { x: 2200, y: 0 }, { x: 3600, y: 0 }, 0.5, 'EGRESS-DD')
const egressSliding = slidingDoorOnWall(rectZone, { x: 2200, y: 0 }, { x: 3600, y: 0 }, 600, 'EGRESS-SD')
const egressZone = { ...rectZone, obstacles: [egressDoor, egressDouble, egressSliding] }
const egressChannel = [{ id: 'CH-1', orientation: 'vertical', offsetMm: 2400, widthMm: 900 }]
assert.equal(channelEgressIssues(egressZone, egressChannel, []).filter(i => i.kind === 'blocked').length, 0, 'DOUBLE_DOOR and SLIDING_DOOR do not block egress paths')

console.log('test-wall-distances passed')
