import type { FurnitureObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { furnitureFootprintRings } from '~/utils/furnitureFootprint'
import { normalizeManualFurnitureGroups, type ManualFurnitureIdFactory } from '~/utils/manualFurnitureGroup'

const SUPPORTED_STAFF_DESK_FAMILIES = new Set([
  'desk-straight', 'desk-l', 'desk-screen-l', 'desk-four-hidden', 'desk-four-open', 'desk-pair', 'desk-l-pair',
])
const CONTACT_DISTANCE_MM = 1
const MIN_CONTACT_LENGTH_MM = 1
const PARALLEL_SIN_TOLERANCE = 1e-3

type ContactPoint = [number, number]
type ContactEdge = [ContactPoint, ContactPoint]
type RowAnchorId = 'row-left' | 'row-right'

interface SideContact {
  neighbor: number
  /** Contact side expressed in this item's local coordinates. */
  anchorOnSelf: RowAnchorId
  length: number
}

function placementDeskSupported(item: FurnitureObject) {
  if (item.layoutRole === 'seat') return false
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const family = furnitureById.get(id)?.seatlessOf || id
  return SUPPORTED_STAFF_DESK_FAMILIES.has(family)
}

function localSideAt(item: FurnitureObject, x: number): [ContactPoint, ContactPoint] {
  const point = (localY: number): ContactPoint => {
    const localX = item.mirrorX ? item.w - x : x, y = item.mirrorY ? item.h - localY : localY
    const dx = localX - item.w / 2, dy = y - item.h / 2, radians = (item.rotation || 0) * Math.PI / 180
    return [item.x + item.w / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
      item.y + item.h / 2 + dx * Math.sin(radians) + dy * Math.cos(radians)]
  }
  return [point(0), point(item.h)]
}

function pointSegmentDistance(point: ContactPoint, a: ContactPoint, b: ContactPoint) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (length * length)))
  return Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dy * t)
}

function sharedEdgeContact([a, aNext]: ContactEdge, [b, bNext]: ContactEdge) {
  const ax = aNext[0] - a[0], ay = aNext[1] - a[1], bx = bNext[0] - b[0], by = bNext[1] - b[1]
  const aLength = Math.hypot(ax, ay), bLength = Math.hypot(bx, by)
  if (aLength < MIN_CONTACT_LENGTH_MM || bLength < MIN_CONTACT_LENGTH_MM) return null
  if (Math.abs(ax * by - ay * bx) / (aLength * bLength) > PARALLEL_SIN_TOLERANCE) return null
  const ux = ax / aLength, uy = ay / aLength
  if (Math.abs((b[0] - a[0]) * uy - (b[1] - a[1]) * ux) > CONTACT_DISTANCE_MM) return null
  const t0 = (b[0] - a[0]) * ux + (b[1] - a[1]) * uy, t1 = (bNext[0] - a[0]) * ux + (bNext[1] - a[1]) * uy
  const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(aLength, Math.max(t0, t1))
  if (hi - lo <= MIN_CONTACT_LENGTH_MM) return null
  const middle = (lo + hi) / 2
  return { point: [a[0] + ux * middle, a[1] + uy * middle] as ContactPoint, length: hi - lo }
}

function footprintEdges(item: FurnitureObject): ContactEdge[] {
  return furnitureFootprintRings(item).flatMap(ring =>
    ring.map((point, index) => [point, ring[(index + 1) % ring.length]!] as ContactEdge))
}

function rowSideContact(item: FurnitureObject, contactPoint: ContactPoint) {
  const left = localSideAt(item, 0), right = localSideAt(item, item.w)
  const leftDistance = pointSegmentDistance(contactPoint, ...left)
  const rightDistance = pointSegmentDistance(contactPoint, ...right)
  if (Math.min(leftDistance, rightDistance) > CONTACT_DISTANCE_MM) return null
  return (leftDistance <= rightDistance ? 'row-left' : 'row-right') as RowAnchorId
}

function sideContactBetween(first: FurnitureObject, second: FurnitureObject) {
  if (Math.abs(Math.sin(((first.rotation || 0) - (second.rotation || 0)) * Math.PI / 180)) >= PARALLEL_SIN_TOLERANCE) return null
  const firstEdges = footprintEdges(first), secondEdges = footprintEdges(second)
  let best: { firstAnchor: RowAnchorId, secondAnchor: RowAnchorId, length: number } | null = null
  for (const a of firstEdges) {
    for (const b of secondEdges) {
      const contact = sharedEdgeContact(a, b)
      if (!contact) continue
      const firstAnchor = rowSideContact(first, contact.point)
      const secondAnchor = rowSideContact(second, contact.point)
      if (!firstAnchor || !secondAnchor) continue
      if (!best || contact.length > best.length) {
        best = { firstAnchor, secondAnchor, length: contact.length }
      }
    }
  }
  return best
}

function withoutManualGroup(item: FurnitureObject): FurnitureObject {
  return {
    ...item, manualGroupId: undefined, manualUnitId: undefined, manualUnitIndex: undefined,
    manualUnitKind: undefined, manualPartIndex: undefined, manualParentId: undefined,
    manualParentAnchorId: undefined, manualDeskRole: undefined, manualChainOrder: undefined,
    manualFlowAngle: undefined, manualFlowStepMm: undefined,
  }
}

const itemCenter = (item: FurnitureObject) => ({ x: item.x + item.w / 2, y: item.y + item.h / 2 })

/**
 * Group tightly side-joined staff desks into manual main/continuation rows so that
 * manual selection, growth, main-desk switching and drag reconciliation all apply.
 */
export function assignAutoLayoutDeskGroups(items: FurnitureObject[]): FurnitureObject[] {
  const result = items.map(item => ({ ...item }))
  const desks = items.map((item, index) => ({ item, index })).filter(entry => placementDeskSupported(entry.item))
  const deskIndices = new Set(desks.map(entry => entry.index))
  const adjacency = new Map<number, SideContact[]>()
  const connect = (from: number, to: number, fromAnchor: RowAnchorId, length: number) => {
    adjacency.set(from, [...(adjacency.get(from) || []), { neighbor: to, anchorOnSelf: fromAnchor, length }])
  }

  for (let i = 0; i < desks.length; i++) {
    for (let j = i + 1; j < desks.length; j++) {
      const first = desks[i]!, second = desks[j]!
      const contact = sideContactBetween(first.item, second.item)
      if (!contact) continue
      connect(first.index, second.index, contact.firstAnchor, contact.length)
      connect(second.index, first.index, contact.secondAnchor, contact.length)
    }
  }

  // Keep deterministic spatial component numbering regardless of input order.
  const unvisited = new Set(desks.map(entry => entry.index))
  const components: number[][] = []
  for (const entry of desks) {
    if (!unvisited.has(entry.index)) continue
    const component: number[] = []
    const pending = [entry.index]
    unvisited.delete(entry.index)
    while (pending.length) {
      const current = pending.pop()!
      component.push(current)
      for (const edge of adjacency.get(current) || []) {
        if (!unvisited.has(edge.neighbor)) continue
        unvisited.delete(edge.neighbor)
        pending.push(edge.neighbor)
      }
    }
    components.push(component)
  }
  const componentAnchorCenter = (component: number[]) => {
    const points = component.map(index => itemCenter(items[index]!))
    return { x: Math.min(...points.map(point => point.x)), y: Math.min(...points.map(point => point.y)) }
  }
  components.sort((a, b) => {
    const ca = componentAnchorCenter(a), cb = componentAnchorCenter(b)
    return ca.x - cb.x || ca.y - cb.y
  })

  const reservedGroupIds = new Set(items.filter((_, index) => !deskIndices.has(index)).map(item => item.manualGroupId).filter(Boolean))
  let groupSerial = 0, unitSerial = 0
  for (const component of components) {
    if (component.length === 1) {
      result[component[0]!] = withoutManualGroup(items[component[0]!]!)
      continue
    }
    const centers = new Map(component.map(index => [index, itemCenter(items[index]!)]))
    const xs = component.map(index => centers.get(index)!.x), ys = component.map(index => centers.get(index)!.y)
    const horizontal = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys)
    const sorted = [...component].sort((a, b) => {
      const pa = centers.get(a)!, pb = centers.get(b)!
      return horizontal ? pa.x - pb.x || pa.y - pb.y : pa.y - pb.y || pa.x - pb.x
    })

    // BFS from the leading desk along real side contacts yields an acyclic adjacent-parent tree.
    const componentSet = new Set(component)
    const root = sorted[0]!
    const parentByIndex = new Map<number, { parentIndex: number, anchorId: RowAnchorId }>()
    const reached = new Set([root])
    const queue = [root]
    while (queue.length) {
      const current = queue.shift()!
      const outgoing = [...(adjacency.get(current) || [])].sort((a, b) => b.length - a.length || a.neighbor - b.neighbor)
      for (const edge of outgoing) {
        if (!componentSet.has(edge.neighbor) || reached.has(edge.neighbor)) continue
        reached.add(edge.neighbor)
        parentByIndex.set(edge.neighbor, { parentIndex: current, anchorId: edge.anchorOnSelf })
        queue.push(edge.neighbor)
      }
    }

    let groupId = ''
    do { groupId = `auto-mg-${groupSerial++}` } while (reservedGroupIds.has(groupId))
    reservedGroupIds.add(groupId)
    const positionByIndex = new Map(sorted.map((index, position) => [index, position]))
    const built = component.map((index) => {
      const item = items[index]!
      const position = positionByIndex.get(index)!
      const parent = parentByIndex.get(index)
      return {
        ...item,
        manualGroupId: groupId,
        manualUnitId: `auto-mu-${unitSerial++}`,
        manualUnitIndex: position,
        manualUnitKind: 'single' as const,
        manualPartIndex: 0,
        manualParentId: parent ? items[parent.parentIndex]!.id : undefined,
        manualParentAnchorId: parent ? parent.anchorId : undefined,
        manualDeskRole: (position === 0 ? 'main' : 'continuation') as FurnitureObject['manualDeskRole'],
        manualChainOrder: undefined,
        manualFlowAngle: undefined,
        manualFlowStepMm: undefined,
      }
    })
    const normalizedById = new Map(normalizeManualFurnitureGroups(built).map(item => [item.id, item]))
    const mainId = items[root]!.id
    for (const index of component) {
      const id = items[index]!.id
      const normalized = normalizedById.get(id)!
      result[index] = { ...normalized, manualDeskRole: id === mainId ? 'main' : 'continuation' }
    }
  }
  return result
}

/** Remap persisted furniture and manual-group references for a freshly applied proposal. */
export function rekeyAppliedProposalFurniture(items: FurnitureObject[], idFactory: ManualFurnitureIdFactory): FurnitureObject[] {
  const idMap = new Map(items.map(item => [item.id, idFactory('f')]))
  const groupIds = new Map<string, string>(), unitIds = new Map<string, string>()
  for (const item of items) {
    if (item.manualGroupId && !groupIds.has(item.manualGroupId)) groupIds.set(item.manualGroupId, idFactory('mg'))
    if (item.manualUnitId && !unitIds.has(item.manualUnitId)) unitIds.set(item.manualUnitId, idFactory('mu'))
  }
  return items.map((item) => {
    const next: FurnitureObject = { ...item, id: idMap.get(item.id)! }
    if (item.manualGroupId) next.manualGroupId = groupIds.get(item.manualGroupId)
    if (item.manualUnitId) next.manualUnitId = unitIds.get(item.manualUnitId)
    if (item.manualParentId) {
      const parentId = idMap.get(item.manualParentId)
      next.manualParentId = parentId
      if (!parentId) next.manualParentAnchorId = undefined
    }
    return next
  })
}
