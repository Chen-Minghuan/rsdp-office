import type { FurnitureObject } from '~/types/office'
import { furnitureFootprintRects, furnitureFootprintRings } from '~/utils/furnitureFootprint'
import { furnitureById } from '~/utils/manualFurniture'
import { ringArea } from './spatial/geometry'
import { ringIntersectionArea } from './spatial/review'

export type ManualFurnitureIdFactory = (prefix: string) => string

function sharesManualDeskLegs(anchor = '') {
  return ['row-left', 'row-right', 'y-chain'].includes(anchor) || /^y-arm-\d+$/.test(anchor)
}

function manualComponent(group: FurnitureObject[], id: string) {
  const byId = new Map(group.map(item => [item.id, item])), component: FurnitureObject[] = []
  const visited = new Set<string>(), pending = [id]
  while (pending.length) {
    const currentId = pending.pop()!
    if (visited.has(currentId) || !byId.has(currentId)) continue
    visited.add(currentId)
    const current = byId.get(currentId)!
    component.push(current)
    for (const item of group) {
      if (!sharesManualDeskLegs(item.manualParentAnchorId)) continue
      if (item.id === currentId && item.manualParentId && byId.has(item.manualParentId)) pending.push(item.manualParentId)
      if (item.manualParentId === currentId) pending.push(item.id)
    }
  }
  return component
}

function manualRowEndpoints(component: FurnitureObject[]) {
  const ids = new Set(component.map(item => item.id))
  return component.filter(item => component.filter(other => {
    if (!sharesManualDeskLegs(other.manualParentAnchorId)) return false
    return other.id === item.id && !!other.manualParentId && ids.has(other.manualParentId)
      || other.manualParentId === item.id && ids.has(other.id)
  }).length <= 1)
}

function isManualYDesk(item: FurnitureObject) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const template = furnitureById.get(id)
  return (template?.seatlessOf || id) === 'desk-y'
}

function defaultManualMain(component: FurnitureObject[], endpoints: FurnitureObject[]) {
  const chain = component.some(item => item.manualChainOrder != null || isManualYDesk(item))
  if (chain) return component.find(isManualYDesk) || [...component].sort((a, b) => (a.manualChainOrder ?? 0) - (b.manualChainOrder ?? 0))[0]!
  if (!endpoints.length) return component[0]!
  const centers = component.map(item => ({ x: item.x + item.w / 2, y: item.y + item.h / 2 }))
  const horizontal = Math.max(...centers.map(point => point.x)) - Math.min(...centers.map(point => point.x))
    >= Math.max(...centers.map(point => point.y)) - Math.min(...centers.map(point => point.y))
  return [...endpoints].sort((a, b) => horizontal
    ? (a.x + a.w / 2) - (b.x + b.w / 2) || (a.y + a.h / 2) - (b.y + b.h / 2)
    : (a.y + a.h / 2) - (b.y + b.h / 2) || (a.x + a.w / 2) - (b.x + b.w / 2))[0]!
}

export function canSetManualFurnitureMain(items: FurnitureObject[], id: string) {
  const target = items.find(item => item.id === id)
  if (!target?.manualGroupId || target.manualDeskRole === 'main') return false
  const group = items.filter(item => item.manualGroupId === target.manualGroupId)
  const component = manualComponent(group, id)
  if (component.length < 2) return false
  if (component.some(item => item.manualChainOrder != null || isManualYDesk(item))) return true
  return manualRowEndpoints(component).some(item => item.id === id)
}

export function manualFurnitureGroupIds(items: FurnitureObject[], id: string) {
  const item = items.find(entry => entry.id === id)
  if (!item?.manualGroupId) return item ? [id] : []
  return items.filter(entry => entry.manualGroupId === item.manualGroupId).map(entry => entry.id)
}

export function manualFurnitureWholeGroupSelected(selectedIds: string[], items: FurnitureObject[]) {
  if (selectedIds.length < 2) return false
  const selected = new Set(selectedIds)
  const groupId = items.find(item => selected.has(item.id))?.manualGroupId
  if (!groupId) return false
  const group = items.filter(item => item.manualGroupId === groupId)
  return group.length === selected.size && group.every(item => selected.has(item.id))
}

/** Recompute derived pair and main/continuation state after an explicit edit only. */
export function normalizeManualFurnitureGroups(items: FurnitureObject[]) {
  const result = items.map(item => ({ ...item }))
  const groups = new Map<string, FurnitureObject[]>()
  for (const item of result) {
    if (!item.manualGroupId) continue
    const group = groups.get(item.manualGroupId) || []
    group.push(item)
    groups.set(item.manualGroupId, group)
  }
  for (const group of groups.values()) {
    const ids = new Set(group.map(item => item.id))
    const units = new Map<string, FurnitureObject[]>()
    for (const item of group) {
      if (item.manualParentId && !ids.has(item.manualParentId)) {
        item.manualParentId = undefined
        item.manualParentAnchorId = undefined
      }
      if (!item.manualUnitId) continue
      const unit = units.get(item.manualUnitId) || []
      unit.push(item)
      units.set(item.manualUnitId, unit)
    }
    for (const unit of units.values()) {
      if (unit.length === 1 && unit[0]!.manualUnitKind === 'pair') {
        unit[0]!.manualUnitKind = 'single'
        unit[0]!.manualPartIndex = 0
      }
      unit.sort((a, b) => (a.manualChainOrder ?? a.manualPartIndex ?? 0) - (b.manualChainOrder ?? b.manualPartIndex ?? 0))
      unit.forEach((item, index) => { if (item.manualChainOrder == null) item.manualPartIndex = index })
    }
    const ordered = [...group].sort((a, b) => (a.manualUnitIndex ?? 0) - (b.manualUnitIndex ?? 0)
      || (a.manualChainOrder ?? a.manualPartIndex ?? 0) - (b.manualChainOrder ?? b.manualPartIndex ?? 0))
    // 同排侧接及 Y 臂连续链路都能共用桌腿；普通上下对桌仍各自保留主桌。
    const byId = new Map(group.map(item => [item.id, item]))
    const linked = new Map<string, string[]>()
    for (const item of group) {
      if (!item.manualParentId || !byId.has(item.manualParentId)
        || !sharesManualDeskLegs(item.manualParentAnchorId)) continue
      linked.set(item.id, [...(linked.get(item.id) || []), item.manualParentId])
      linked.set(item.manualParentId, [...(linked.get(item.manualParentId) || []), item.id])
    }
    const visited = new Set<string>()
    for (const entry of ordered) {
      if (visited.has(entry.id)) continue
      const component: FurnitureObject[] = []
      const pending = [entry]
      while (pending.length) {
        const item = pending.pop()!
        if (visited.has(item.id)) continue
        visited.add(item.id)
        component.push(item)
        for (const id of linked.get(item.id) || []) {
          const next = byId.get(id)
          if (next && !visited.has(id)) pending.push(next)
        }
      }
      component.sort((a, b) => ordered.indexOf(a) - ordered.indexOf(b))
      const endpoints = manualRowEndpoints(component)
      const existingMain = component.find(item => item.manualDeskRole === 'main')
      const chain = component.some(item => item.manualChainOrder != null || isManualYDesk(item))
      const main = existingMain && (chain || endpoints.some(item => item.id === existingMain.id))
        ? existingMain : defaultManualMain(component, endpoints)
      component.forEach(item => { item.manualDeskRole = item.id === main.id ? 'main' : 'continuation' })
    }
  }
  return result
}

export function withManualFurnitureMain(items: FurnitureObject[], id: string) {
  const target = items.find(item => item.id === id)
  if (!target?.manualGroupId || !canSetManualFurnitureMain(items, id)) return items
  const group = items.filter(item => item.manualGroupId === target.manualGroupId)
  const component = new Set(manualComponent(group, id).map(item => item.id))
  return items.map(item => component.has(item.id)
    ? { ...item, manualDeskRole: item.id === id ? 'main' as const : 'continuation' as const }
    : item)
}

function placementDeskSupported(item: FurnitureObject) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const template = furnitureById.get(id)
  return ['desk-straight', 'desk-l', 'desk-screen-l', 'desk-four-hidden', 'desk-four-open', 'desk-pair', 'desk-l-pair'].includes(template?.seatlessOf || id)
}

/** 四人桌与对桌只通过左右侧边建立连接，不参与上下对桌单元。 */
function pairContactSupported(item: FurnitureObject) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const template = furnitureById.get(id)
  return ['desk-straight', 'desk-l', 'desk-screen-l'].includes(template?.seatlessOf || id)
}

function deskFamilyId(item: FurnitureObject) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  return furnitureById.get(id)?.seatlessOf || id
}

function hasBoundProduct(item: FurnitureObject) {
  return !!item.productSelection?.product || !!item.productId
}

/** 对桌模块统一按来源是否为手动单桌变体选择模板。 */
export function continuationPairTemplate(source: FurnitureObject) {
  const seatless = !!source.moduleSnapshot?.seatlessOf || !!source.furnitureTemplateId?.endsWith('-desk-only')
  return furnitureById.get(seatless ? 'desk-pair-desk-only' : 'desk-pair') || furnitureById.get('desk-pair')!
}

function canRepresentDeskAsPair(item: FurnitureObject, pairHeight?: number) {
  return !item.moduleSnapshot && !hasBoundProduct(item) && (item.heightMm == null || item.heightMm === pairHeight)
}

/** 直线桌上下对桌直接合并为一张 2 人位对桌模块（宽不变、进深加倍）。 */
export function straightPairMerge(source: FurnitureObject, direction: -1 | 1): FurnitureObject | null {
  const template = continuationPairTemplate(source)
  if (!canRepresentDeskAsPair(source, template.heightMm)) return null
  const w = source.w, h = source.h * 2
  const cx = source.x + source.w / 2, cy = source.y + source.h / 2
  const radians = source.rotation * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
  const localDy = (direction * source.h / 2) * (source.mirrorY ? -1 : 1)
  const shiftX = -localDy * sin, shiftY = localDy * cos
  return {
    ...source,
    id: source.id,
    x: cx + shiftX - w / 2, y: cy + shiftY - h / 2, w, h,
    rotation: ((source.rotation % 360) + 360) % 360,
    mirrorX: source.mirrorX, mirrorY: source.mirrorY,
    furnitureTemplateId: template.id, label: template.name, wingWidthMm: undefined,
    ...(template.heightMm ? { heightMm: template.heightMm } : {}),
    productId: '', productSelection: undefined, layoutConfirmed: false,
    layoutGroupId: undefined, layoutClusterId: undefined, layoutRole: undefined,
    layoutSettings: undefined, mixedBundleId: undefined, layoutReference: undefined,
    moduleSnapshot: undefined,
  } as FurnitureObject
}

function lPairTemplate(source: FurnitureObject) {
  const seatless = !!source.moduleSnapshot?.seatlessOf || !!source.furnitureTemplateId?.endsWith('-desk-only')
  return furnitureById.get(seatless ? 'desk-l-pair-desk-only' : 'desk-l-pair') || furnitureById.get('desk-l-pair')!
}

function ringSetArea(rings: Array<Array<[number, number]>>) {
  return rings.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0)
}

function ringSetIntersectionArea(first: Array<Array<[number, number]>>, second: Array<Array<[number, number]>>) {
  return first.reduce((sum, a) => sum + second.reduce((inner, b) => inner + ringIntersectionArea(a, b), 0), 0)
}

/** L 桌镜像拼成完整对桌轮廓（竖向或横向）时，合并为一张职员L型对桌模块。 */
export function lPairMergeFromDesks(source: FurnitureObject, other: FurnitureObject): FurnitureObject | null {
  const family = deskFamilyId(source)
  if (family !== 'desk-l') return null
  if (deskFamilyId(other) !== family) return null
  const template = lPairTemplate(source)
  if (!canRepresentDeskAsPair(source, template.heightMm) || !canRepresentDeskAsPair(other, template.heightMm)) return null
  if (source.manualUnitKind === 'pair' || other.manualUnitKind === 'pair') return null
  if (Math.abs(source.w - other.w) > 0.01 || Math.abs(source.h - other.h) > 0.01) return null
  if (Math.abs((source.wingWidthMm ?? 550) - (other.wingWidthMm ?? 550)) > 0.01) return null
  if (![source.w, source.h].every(value => Number.isFinite(value) && value > 0)) return null
  const sourceRings = furnitureFootprintRings(source), otherRings = furnitureFootprintRings(other)
  const sourceArea = ringSetArea(sourceRings), otherArea = ringSetArea(otherRings)
  if (sourceArea <= 0 || otherArea <= 0) return null
  const centerX = (source.x + source.w / 2 + other.x + other.w / 2) / 2
  const centerY = (source.y + source.h / 2 + other.y + other.h / 2) / 2
  const rotations = [...new Set([normalizedAngle(source.rotation), normalizedAngle(source.rotation + 180)])]
  const mirrors: Array<true | undefined> = source.mirrorX ? [true, undefined] : [undefined, true]
  const candidates = [
    ...rotations.flatMap(rotation => mirrors.map(mirrorX => ({
      w: source.w, h: source.h * 2, rotation, mirrorX, mirrorY: undefined as true | undefined,
    }))),
    { w: source.w * 2, h: source.h, rotation: normalizedAngle(source.rotation),
      mirrorX: undefined as true | undefined, mirrorY: source.mirrorY ? true as const : undefined },
  ]
  for (const shape of candidates) {
    const candidate = {
      ...source,
      id: source.id, x: centerX - shape.w / 2, y: centerY - shape.h / 2, ...shape,
      furnitureTemplateId: template.id, label: template.name,
      ...(template.heightMm ? { heightMm: template.heightMm } : {}),
      productId: '', productSelection: undefined, layoutConfirmed: false,
      layoutGroupId: undefined, layoutClusterId: undefined, layoutRole: undefined,
      layoutSettings: undefined, mixedBundleId: undefined, layoutReference: undefined,
      moduleSnapshot: undefined,
    } as FurnitureObject
    const pairRings = furnitureFootprintRings(candidate)
    const pairArea = ringSetArea(pairRings)
    const tolerance = Math.max(1, pairArea * 1e-5)
    if (Math.abs(sourceArea + otherArea - pairArea) > tolerance) continue
    if (Math.abs(ringSetIntersectionArea(sourceRings, pairRings) - sourceArea) > tolerance) continue
    if (Math.abs(ringSetIntersectionArea(otherRings, pairRings) - otherArea) > tolerance) continue
    if (ringSetIntersectionArea(sourceRings, otherRings) > tolerance) continue
    return candidate
  }
  return null
}

function straightPairDirection(source: FurnitureObject, candidate: FurnitureObject): -1 | 1 | null {
  if (deskFamilyId(source) !== 'desk-straight' || deskFamilyId(candidate) !== 'desk-straight') return null
  if (!canRepresentDeskAsPair(candidate, continuationPairTemplate(source).heightMm)) return null
  if (Math.abs(source.w - candidate.w) > 0.01 || Math.abs(source.h - candidate.h) > 0.01) return null
  if (Math.abs(((((source.rotation - candidate.rotation) % 180) + 180) % 180)) > 0.01) return null
  if (source.mirrorX || source.mirrorY || candidate.mirrorX || candidate.mirrorY) return null
  const dx = (candidate.x + candidate.w / 2) - (source.x + source.w / 2)
  const dy = (candidate.y + candidate.h / 2) - (source.y + source.h / 2)
  const radians = source.rotation * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
  const localX = dx * cos + dy * sin, localY = -dx * sin + dy * cos
  if (Math.abs(localX) > 0.01) return null
  if (Math.abs(localY + source.h) < 0.01) return -1
  if (Math.abs(localY - source.h) < 0.01) return 1
  return null
}

type ContactPoint = [number, number]
type ContactEdge = [ContactPoint, ContactPoint]

function sharedEdgeContact([a, aNext]: ContactEdge, [b, bNext]: ContactEdge) {
  const ax = aNext[0] - a[0], ay = aNext[1] - a[1], bx = bNext[0] - b[0], by = bNext[1] - b[1]
  const aLength = Math.hypot(ax, ay), bLength = Math.hypot(bx, by)
  if (aLength < 1 || bLength < 1 || Math.abs(ax * by - ay * bx) / (aLength * bLength) > 1e-6) return null
  const ux = ax / aLength, uy = ay / aLength
  if (Math.abs((b[0] - a[0]) * uy - (b[1] - a[1]) * ux) > 0.01) return null
  const t0 = (b[0] - a[0]) * ux + (b[1] - a[1]) * uy, t1 = (bNext[0] - a[0]) * ux + (bNext[1] - a[1]) * uy
  const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(aLength, Math.max(t0, t1))
  if (hi - lo <= 1) return null
  const middle = (lo + hi) / 2
  return { point: [a[0] + ux * middle, a[1] + uy * middle] as ContactPoint, length: hi - lo }
}

function footprintEdges(item: FurnitureObject): ContactEdge[] {
  return furnitureFootprintRings(item).flatMap(ring => ring.map((point, index) => [point, ring[(index + 1) % ring.length]!]))
}

function sharedFootprintContacts(first: ContactEdge[], second: ContactEdge[]) {
  return first.flatMap(a => second.flatMap(b => {
    const contact = sharedEdgeContact(a, b)
    return contact ? [contact] : []
  }))
}

function pointSegmentDistance(point: ContactPoint, a: ContactPoint, b: ContactPoint) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (length * length)))
  return Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dy * t)
}

function sharedEdge(items: FurnitureObject[], candidate: FurnitureObject) {
  let best: { source: FurnitureObject, point: ContactPoint, length: number, anchorId: 'row-left' | 'row-right' } | null = null
  const candidateEdges = footprintEdges(candidate)
  for (const source of items) {
    if (!placementDeskSupported(source)) continue
    const left = localSideAt(source, 0), right = localSideAt(source, source.w)
    for (const { point, length } of sharedFootprintContacts(footprintEdges(source), candidateEdges)) {
      const leftDistance = pointSegmentDistance(point, ...left), rightDistance = pointSegmentDistance(point, ...right)
      if (Math.min(leftDistance, rightDistance) > 0.02) continue
      const anchorId = leftDistance <= rightDistance ? 'row-left' : 'row-right'
      if (!best || length > best.length) best = { source, point, length, anchorId }
    }
  }
  return best
}

function localSideAt(item: FurnitureObject, x: number): [ContactPoint, ContactPoint] {
  const point = (localY: number): ContactPoint => {
    const localX = item.mirrorX ? item.w - x : x, y = item.mirrorY ? item.h - localY : localY
    const dx = localX - item.w / 2, dy = y - item.h / 2, radians = item.rotation * Math.PI / 180
    return [item.x + item.w / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
      item.y + item.h / 2 + dx * Math.sin(radians) + dy * Math.cos(radians)]
  }
  return [point(0), point(item.h)]
}

function sharedPairEdge(items: FurnitureObject[], candidate: FurnitureObject) {
  if (!pairContactSupported(candidate)) return null
  let best: { source: FurnitureObject, length: number, anchorId: 'pair-back' | 'pair-front' } | null = null
  const candidateEdges = footprintEdges(candidate)
  for (const source of items) {
    if (!pairContactSupported(source) || source.manualUnitKind === 'pair') continue
    const back = localPairSideAt(source, 0), front = localPairSideAt(source, source.h)
    for (const { point, length } of sharedFootprintContacts(footprintEdges(source), candidateEdges)) {
      const backDistance = pointSegmentDistance(point, ...back), frontDistance = pointSegmentDistance(point, ...front)
      if (Math.min(backDistance, frontDistance) > 0.02) continue
      const anchorId = backDistance <= frontDistance ? 'pair-back' : 'pair-front'
      if (!best || length > best.length) best = { source, length, anchorId }
    }
  }
  return best
}

function localPairSideAt(item: FurnitureObject, y: number): [ContactPoint, ContactPoint] {
  const point = (localX: number): ContactPoint => {
    const x = item.mirrorX ? item.w - localX : localX, localY = item.mirrorY ? item.h - y : y
    const dx = x - item.w / 2, dy = localY - item.h / 2, radians = item.rotation * Math.PI / 180
    return [item.x + item.w / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
      item.y + item.h / 2 + dx * Math.sin(radians) + dy * Math.cos(radians)]
  }
  return [point(0), point(item.w)]
}

/** Attach a generated opposite desk to an existing side-by-side row without losing its pair unit. */
export function attachManualFurnitureSideContact(items: FurnitureObject[], candidate: FurnitureObject) {
  if (!placementDeskSupported(candidate)) return candidate
  const contact = sharedEdge(items, candidate)
  return contact ? {
    ...candidate, manualParentId: contact.source.id, manualParentAnchorId: contact.anchorId,
  } : candidate
}

export interface ManualFurniturePlacementPlan {
  /** 放置后的完整家具列表：直线桌上下贴边合并时原桌被对桌模块替换，候选件不再单独存在。 */
  items: FurnitureObject[]
  additions: FurnitureObject[]
  updates: FurnitureObject[]
}

function placementPlanFromResult(original: FurnitureObject[], result: FurnitureObject[]): ManualFurniturePlacementPlan {
  const originalById = new Map(original.map(item => [item.id, item]))
  return {
    items: result,
    additions: result.filter(item => !originalById.has(item.id)).map(item => ({ ...item })),
    updates: result.filter(item => {
      const before = originalById.get(item.id)
      return !!before && JSON.stringify(before) !== JSON.stringify(item)
    }).map(item => ({ ...item })),
  }
}

/** 自动成组/合并会改写现有家具时，若其中包含锁定家具则跳过成组，让候选家具保持独立。 */
function placementPlanKeepingLocked(items: FurnitureObject[], candidate: FurnitureObject,
  plan: ManualFurniturePlacementPlan, additionalLocks: ReadonlySet<string>): ManualFurniturePlacementPlan {
  const lockedIds = new Set([...additionalLocks, ...items.filter(item => item.locked).map(item => item.id)])
  if (!plan.updates.some(update => lockedIds.has(update.id))
    && !items.some(item => lockedIds.has(item.id) && !plan.items.some(next => next.id === item.id))) return plan
  return placementPlanFromResult(items, [...items.map(item => ({ ...item })), { ...candidate }])
}

/** 规划目录放置/拖动贴边结果：左右形成同排；直线桌上下贴边合并为一张对桌模块；其余上下对桌保留单元或旧格式。 */
export function planManualFurniturePlacement(
  items: FurnitureObject[], candidate: FurnitureObject, idFactory: ManualFurnitureIdFactory,
  additionalLocks: ReadonlySet<string> = new Set(),
): ManualFurniturePlacementPlan {
  const result = [...items.map(item => ({ ...item })), { ...candidate }]
  if (!placementDeskSupported(candidate)) return placementPlanKeepingLocked(items, candidate, placementPlanFromResult(items, result), additionalLocks)
  const contact = sharedEdge(items, candidate)
  const pairContact = contact ? null : sharedPairEdge(items, candidate)
  const attachment = contact || pairContact
  if (attachment) {
    const source = result.find(item => item.id === attachment.source.id)!
    const placed = result.find(item => item.id === candidate.id)!
    const direction = straightPairDirection(source, placed)
    const merged = direction != null ? straightPairMerge(source, direction) : lPairMergeFromDesks(source, placed)
    if (merged) {
      const sourceIndex = result.findIndex(item => item.id === source.id)
      result[sourceIndex] = merged
      result.splice(result.findIndex(item => item.id === placed.id), 1)
      if (merged.manualGroupId) {
        const group = result.filter(item => item.manualGroupId === merged.manualGroupId)
        const normalized = new Map(normalizeManualFurnitureGroups(group).map(item => [item.id, item]))
        for (let index = 0; index < result.length; index++) {
          const next = normalized.get(result[index]!.id)
          if (next) result[index] = next
        }
      }
      return placementPlanKeepingLocked(items, candidate, placementPlanFromResult(items, result), additionalLocks)
    }
  }
  if (!attachment) return placementPlanKeepingLocked(items, candidate, placementPlanFromResult(items, result), additionalLocks)
  const groupId = attachment.source.manualGroupId || idFactory('mg')
  const scoped = attachment.source.manualGroupId ? result.filter(item => item.manualGroupId === groupId || item.id === candidate.id)
    : result.filter(item => item.id === attachment.source.id || item.id === candidate.id)
  const source = scoped.find(item => item.id === attachment.source.id)!
  const placed = scoped.find(item => item.id === candidate.id)!
  Object.assign(source, {
    manualGroupId: groupId, manualUnitId: source.manualUnitId || idFactory('mu'),
    manualUnitIndex: source.manualUnitIndex ?? 0, manualUnitKind: pairContact ? 'pair' : source.manualUnitKind || 'single',
    manualPartIndex: pairContact ? 0 : source.manualPartIndex ?? 0,
  })
  Object.assign(placed, {
    manualGroupId: groupId, manualUnitId: pairContact ? source.manualUnitId : idFactory('mu'),
    manualUnitIndex: pairContact ? source.manualUnitIndex : Math.max(0, ...scoped.map(item => item.manualUnitIndex ?? 0)) + 1,
    manualUnitKind: pairContact ? 'pair' as const : 'single' as const, manualPartIndex: pairContact ? 1 : 0,
    manualParentId: source.id, manualParentAnchorId: attachment.anchorId,
  })
  const normalized = new Map(normalizeManualFurnitureGroups(scoped).map(item => [item.id, item]))
  return placementPlanKeepingLocked(items, candidate, placementPlanFromResult(items, result.map(item => normalized.get(item.id) || item)), additionalLocks)
}

/** Group catalog placement by real side contact; left/right forms rows and top/bottom forms a pair. */
export function attachManualFurniturePlacement(
  items: FurnitureObject[], candidate: FurnitureObject, idFactory: ManualFurnitureIdFactory,
) {
  return planManualFurniturePlacement(items, candidate, idFactory).items
}

/** A slide along the original seam is valid while the same footprint edges still overlap. */
function keepsManualDeskSeam(a: FurnitureObject, b: FurnitureObject, moved: Map<string, FurnitureObject>) {
  const nextA = moved.get(a.id), nextB = moved.get(b.id)
  if (!!nextA === !!nextB) return true
  const dx = (nextB ? nextB.x - b.x : 0) - (nextA ? nextA.x - a.x : 0)
  const dy = (nextB ? nextB.y - b.y : 0) - (nextA ? nextA.y - a.y : 0)
  const edges = footprintEdges(a)
  return footprintEdges(b).some(edge => {
    const translated: ContactEdge = [[edge[0][0] + dx, edge[0][1] + dy], [edge[1][0] + dx, edge[1][1] + dy]]
    return edges.some(other => sharedEdgeContact(other, edge) && sharedEdgeContact(other, translated))
  })
}

function withoutManualFurnitureGroup(item: FurnitureObject): FurnitureObject {
  return {
    ...item, manualGroupId: undefined, manualUnitId: undefined, manualUnitIndex: undefined,
    manualUnitKind: undefined, manualPartIndex: undefined, manualParentId: undefined,
    manualParentAnchorId: undefined, manualDeskRole: undefined, manualChainOrder: undefined,
    manualFlowAngle: undefined, manualFlowStepMm: undefined,
  }
}

/** Reconcile only the groups touched by a validated translation. */
export function reconcileManualFurnitureMove(
  items: FurnitureObject[], candidates: FurnitureObject[], idFactory: ManualFurnitureIdFactory,
  additionalLocks: ReadonlySet<string> = new Set(),
  allowJoin = true,
) {
  const updates = new Map(candidates.map(item => [item.id, item]))
  const affected = new Set(candidates.flatMap(item => item.manualGroupId ? [item.manualGroupId] : []))
  for (const groupId of affected) {
    const group = items.filter(item => item.manualGroupId === groupId)
    if (group.length === 1) {
      const id = group[0]!.id
      updates.set(id, withoutManualFurnitureGroup(updates.get(id)!))
      continue
    }
    const byId = new Map(group.map(item => [item.id, item]))
    const nextGroup = group.map(item => ({ ...(updates.get(item.id) || item) }))
    const links = new Map(group.map(item => [item.id, new Set<string>()]))
    const pairs = new Map<string, FurnitureObject[]>()
    const connect = (a: string, b: string) => {
      links.get(a)!.add(b)
      links.get(b)!.add(a)
    }
    let broken = false
    for (const item of nextGroup) {
      if (item.manualParentId) {
        const parent = byId.get(item.manualParentId)
        if (parent && keepsManualDeskSeam(parent, byId.get(item.id)!, updates)) connect(item.id, parent.id)
        else {
          item.manualParentId = undefined
          item.manualParentAnchorId = undefined
          broken = true
        }
      }
      if (item.manualUnitKind === 'pair' && item.manualUnitId) {
        const pair = pairs.get(item.manualUnitId) || []
        pair.push(item)
        pairs.set(item.manualUnitId, pair)
      }
    }
    // A paired unit can have two row parents and no explicit seam between its own desks.
    for (const [first, second] of pairs.values()) {
      if (!first || !second) continue
      if (keepsManualDeskSeam(byId.get(first.id)!, byId.get(second.id)!, updates)) connect(first.id, second.id)
      else {
        for (const item of [first, second]) {
          item.manualUnitId = undefined
          item.manualUnitKind = 'single'
          item.manualPartIndex = 0
        }
        broken = true
      }
    }
    if (!broken) continue

    const unvisited = new Map(nextGroup.map(item => [item.id, item]))
    let keepGroupId = true
    for (const entry of nextGroup) {
      if (!unvisited.delete(entry.id)) continue
      const component = [entry]
      for (const item of component) {
        for (const id of links.get(item.id)!) {
          const neighbor = unvisited.get(id)
          if (neighbor) {
            unvisited.delete(id)
            component.push(neighbor)
          }
        }
      }
      if (component.length === 1) {
        updates.set(entry.id, withoutManualFurnitureGroup(entry))
        continue
      }
      const componentId = keepGroupId ? groupId : idFactory('mg')
      keepGroupId = false
      for (const item of component) item.manualGroupId = componentId
      for (const item of normalizeManualFurnitureGroups(component)) updates.set(item.id, item)
    }
  }
  // A standalone desk moved back against another desk is re-attached with the same contact rules as placement.
  if (!allowJoin) return { updates, removedIds: [] as string[] }
  const merged = items.map(item => ({ ...(updates.get(item.id) || item) }))
  const removedIds = new Set<string>()
  let reconciled = false
  for (const candidate of candidates) {
    const current = merged.find(item => item.id === candidate.id)
    if (!current || current.manualGroupId) continue
    const others = merged.filter(item => item.id !== current.id)
    const plan = planManualFurniturePlacement(others, current, idFactory, additionalLocks)
    const planById = new Map(plan.items.map(item => [item.id, item]))
    const keptCandidate = planById.get(current.id)
    if (keptCandidate && !keptCandidate.manualGroupId) continue
    reconciled = true
    if (keptCandidate) {
      for (let index = 0; index < merged.length; index++) merged[index] = planById.get(merged[index]!.id) || merged[index]!
    } else {
      for (let index = 0; index < merged.length; index++) merged[index] = planById.get(merged[index]!.id) || merged[index]!
      const index = merged.findIndex(item => item.id === current.id)
      if (index >= 0) merged.splice(index, 1)
      removedIds.add(current.id)
    }
  }
  if (reconciled) for (const item of merged) updates.set(item.id, item)
  for (const id of removedIds) updates.delete(id)
  return { updates, removedIds: [...removedIds] }
}

function manualFurniturePivot(items: FurnitureObject[]) {
  const rects = items.flatMap(furnitureFootprintRects)
  const minX = Math.min(...rects.map(rect => rect.x)), maxX = Math.max(...rects.map(rect => rect.x + rect.w))
  const minY = Math.min(...rects.map(rect => rect.y)), maxY = Math.max(...rects.map(rect => rect.y + rect.h))
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
}

const normalizedAngle = (angle: number) => ((angle % 360) + 360) % 360
const itemCenter = (item: FurnitureObject) => ({ x: item.x + item.w / 2, y: item.y + item.h / 2 })
const centeredAt = (item: FurnitureObject, point: { x: number, y: number }) => ({ x: point.x - item.w / 2, y: point.y - item.h / 2 })

/** Rigid group rotation around the shared footprint center; relationships stay unchanged. */
export function rotateManualFurnitureItems(items: FurnitureObject[], angleDeg: number) {
  const pivot = manualFurniturePivot(items), radians = angleDeg * Math.PI / 180
  const cos = Math.cos(radians), sin = Math.sin(radians)
  return items.map(item => {
    const center = itemCenter(item), dx = center.x - pivot.x, dy = center.y - pivot.y
    return {
      ...item, ...centeredAt(item, { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos }),
      rotation: normalizedAngle(item.rotation + angleDeg),
      manualFlowAngle: item.manualFlowAngle == null ? undefined : normalizedAngle(item.manualFlowAngle + angleDeg),
    }
  })
}

/** Mirror the whole arrangement through its shared vertical/horizontal axis. */
export function mirrorManualFurnitureItems(items: FurnitureObject[], axis: 'x' | 'y') {
  const pivot = manualFurniturePivot(items)
  return items.map(item => {
    const center = itemCenter(item)
    const point = axis === 'x' ? { x: pivot.x * 2 - center.x, y: center.y } : { x: center.x, y: pivot.y * 2 - center.y }
    return {
      ...item, ...centeredAt(item, point), rotation: normalizedAngle(-item.rotation),
      ...(axis === 'x' ? { mirrorX: !item.mirrorX } : { mirrorY: !item.mirrorY }),
      manualFlowAngle: item.manualFlowAngle == null ? undefined
        : normalizedAngle(axis === 'x' ? 180 - item.manualFlowAngle : -item.manualFlowAngle),
    }
  })
}

/** Determine completeness against the source room at the time of copying. */
export function prepareManualFurnitureCopies(copies: FurnitureObject[], sourceItems: FurnitureObject[]) {
  const selectedIds = new Set(copies.map(item => item.id))
  const groupSizes = new Map<string, number>()
  const partialGroups = new Set<string>()
  for (const item of sourceItems) {
    if (!item.manualGroupId) continue
    groupSizes.set(item.manualGroupId, (groupSizes.get(item.manualGroupId) || 0) + 1)
    if (!selectedIds.has(item.id)) partialGroups.add(item.manualGroupId)
  }
  return copies.map(copy => copy.manualGroupId && (groupSizes.get(copy.manualGroupId) || 0) > 1
    && !partialGroups.has(copy.manualGroupId) ? copy : withoutManualFurnitureGroup(copy))
}

/** Remap every persisted relationship on a prepared copy. */
export function rekeyManualFurnitureCopies(copies: FurnitureObject[], idFactory: ManualFurnitureIdFactory) {
  const idMap = new Map(copies.map(item => [item.id, idFactory('f')]))
  const groupIds = new Map<string, string>(), unitIds = new Map<string, string>()
  return copies.map(copy => {
    const id = idMap.get(copy.id)!
    if (!copy.manualGroupId) return { ...copy, id }
    if (!groupIds.has(copy.manualGroupId)) groupIds.set(copy.manualGroupId, idFactory('mg'))
    if (copy.manualUnitId && !unitIds.has(copy.manualUnitId)) unitIds.set(copy.manualUnitId, idFactory('mu'))
    const parentId = copy.manualParentId ? idMap.get(copy.manualParentId) : undefined
    return {
      ...copy,
      id,
      manualGroupId: groupIds.get(copy.manualGroupId),
      manualUnitId: copy.manualUnitId ? unitIds.get(copy.manualUnitId) : undefined,
      manualParentId: parentId,
      manualParentAnchorId: parentId ? copy.manualParentAnchorId : undefined,
    }
  })
}
