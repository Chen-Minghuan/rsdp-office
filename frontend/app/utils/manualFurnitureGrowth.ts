import type { FurnitureObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { attachManualFurnitureSideContact, normalizeManualFurnitureGroups, type ManualFurnitureIdFactory } from './manualFurnitureGroup'
import { yDeskGeometry, type YDeskArm } from './yDeskGeometry'
import { furnitureIntersects } from './meetingFurnitureCollision'
import { hasSelectedProduct } from './catalogSelection'

export type ManualGrowthCombination = 'mirror' | 'same'
export type ManualGrowthType = 'straight' | 'y'
export type ManualGrowthAnchor = 'row-left' | 'row-right' | 'pair-back' | 'pair-front' | 'y-arm' | 'y-chain'
export interface ManualGrowthHandle {
  key: string
  sourceId: string
  anchorId: string
  kind: ManualGrowthAnchor
  unitKind: 'single' | 'pair'
  x: number
  y: number
  maxCount?: number
  armIndex?: number
  combinations?: ManualGrowthCombination[]
  growthTypes?: ManualGrowthType[]
}
export interface ManualGrowthPlan {
  groupId: string
  updates: FurnitureObject[]
  additions: FurnitureObject[]
}

const MAX_GROWTH_COUNT = 50
const normalizeAngle = (angle: number) => ((angle % 360) + 360) % 360
const center = (item: FurnitureObject) => ({ x: item.x + item.w / 2, y: item.y + item.h / 2 })

function sourceTemplateId(item: FurnitureObject) {
  const id = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const template = furnitureById.get(id)
  return template?.seatlessOf || id
}

function supportedKind(item: FurnitureObject) {
  const id = sourceTemplateId(item)
  if (id === 'desk-y') return 'y'
  if (id === 'desk-l' || id === 'desk-screen-l') return 'l'
  if (id === 'desk-straight') return 'straight'
  return ''
}

function localVector(item: FurnitureObject, x: number, y: number) {
  const signX = item.mirrorX ? -1 : 1, signY = item.mirrorY ? -1 : 1
  const radians = item.rotation * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
  const dx = x * signX, dy = y * signY
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos }
}

function localPoint(item: FurnitureObject, x: number, y: number) {
  const origin = center(item), vector = localVector(item, x, y)
  return { x: origin.x + vector.x, y: origin.y + vector.y }
}

function unitMap(items: FurnitureObject[]) {
  const result = new Map<string, FurnitureObject[]>()
  for (const item of items) {
    const key = item.manualUnitId || `item:${item.id}`
    const unit = result.get(key) || []
    unit.push(item)
    result.set(key, unit)
  }
  return result
}

function handle(source: FurnitureObject, anchorId: string, kind: ManualGrowthAnchor, unitKind: 'single' | 'pair', point: { x: number, y: number }, armIndex?: number): ManualGrowthHandle {
  return {
    key: kind === 'y-arm' ? `${source.id}:y-arm:${armIndex}` : `${source.id}:${anchorId}`,
    sourceId: source.id, anchorId, kind, unitKind, x: point.x, y: point.y,
    ...(kind === 'pair-back' || kind === 'pair-front' ? { maxCount: supportedKind(source) === 'l' ? undefined : 1 } : {}),
    ...(armIndex == null ? {} : { armIndex }),
  }
}

function worldYArm(item: FurnitureObject, arm: YDeskArm) {
  const anchor = localPoint(item, arm.anchor[0] - item.w / 2, arm.anchor[1] - item.h / 2)
  const edge = localVector(item, arm.edge[0], arm.edge[1])
  const radial = localVector(item, arm.axis[0], arm.axis[1])
  let axis = { x: edge.y, y: -edge.x }
  if (axis.x * radial.x + axis.y * radial.y < 0) axis = { x: -axis.x, y: -axis.y }
  const length = Math.hypot(axis.x, axis.y) || 1
  const edgeLength = Math.hypot(edge.x, edge.y) || 1
  return { anchor, axis: { x: axis.x / length, y: axis.y / length }, edge: { x: edge.x / edgeLength, y: edge.y / edgeLength } }
}

function yStraightPreview(source: FurnitureObject, world: ReturnType<typeof worldYArm>) {
  const template = furnitureById.get('desk-straight-desk-only')!
  const angle = Math.atan2(world.axis.y, world.axis.x) * 180 / Math.PI
  const base = {
    ...clearAutomaticLayout(source), w: template.widthMm, h: template.depthMm,
    furnitureTemplateId: template.id, label: template.name,
  }
  return [0, 1].map(partIndex => positionedCopy(base, `preview-y-straight-${partIndex}`, {
    x: world.anchor.x + world.axis.x * template.widthMm / 2 + world.edge.x * (partIndex === 0 ? -1 : 1) * template.depthMm / 2,
    y: world.anchor.y + world.axis.y * template.widthMm / 2 + world.edge.y * (partIndex === 0 ? -1 : 1) * template.depthMm / 2,
  }, angle + partIndex * 180, partIndex === 0 ? undefined : true))
}

/** Attach arm 0 of a new Y to the clicked port; its other two arms stay available. */
function yDeskAttachment(source: FurnitureObject, id: string, joint: { x: number, y: number }, axis: { x: number, y: number }) {
  const template = furnitureById.get('desk-y-desk-only')!
  const w = supportedKind(source) === 'y' ? source.w : template.widthMm
  const h = supportedKind(source) === 'y' ? source.h : template.depthMm
  const arm = yDeskGeometry(w, h).arms[0]!
  const baseAngle = Math.atan2(arm.axis[1], arm.axis[0]) * 180 / Math.PI
  const angle = Math.atan2(axis.y, axis.x) * 180 / Math.PI
  const rotation = normalizeAngle(angle + 180 - baseAngle)
  const radians = rotation * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
  const dx = arm.anchor[0] - w / 2, dy = arm.anchor[1] - h / 2
  const origin = { x: joint.x - dx * cos + dy * sin, y: joint.y - dx * sin - dy * cos }
  return {
    ...clearAutomaticLayout(source), id, x: origin.x - w / 2, y: origin.y - h / 2, w, h, rotation,
    mirrorX: undefined, mirrorY: undefined, label: template.name, furnitureTemplateId: template.id,
    manualChainOrder: undefined, manualFlowAngle: undefined, manualFlowStepMm: undefined,
  } as FurnitureObject
}

function worldYChainTerminal(item: FurnitureObject) {
  const angle = (item.manualFlowAngle ?? item.rotation) * Math.PI / 180
  const axis = { x: Math.cos(angle), y: Math.sin(angle) }
  const step = item.manualFlowStepMm || item.w
  const chainCenter = center(item), edge = worldYChainEdge(item)
  const lateral = (item.manualChainOrder % 2 === 0 ? 1 : -1) * item.h / 2
  const origin = { x: chainCenter.x - edge.x * lateral, y: chainCenter.y - edge.y * lateral }
  return { anchor: { x: origin.x + axis.x * step / 2, y: origin.y + axis.y * step / 2 }, axis }
}

function worldYChainEdge(item: FurnitureObject) {
  const vector = localVector(item, 0, 1)
  const sign = (item.manualChainOrder || 1) % 2 === 1 ? 1 : -1
  const length = Math.hypot(vector.x, vector.y) || 1
  return { x: sign * vector.x / length, y: sign * vector.y / length }
}

export function manualFurnitureHasCombinationOptions(item: FurnitureObject) {
  return supportedKind(item) === 'l'
}

export function manualFurnitureGrowthHandles(items: FurnitureObject[]): ManualGrowthHandle[] {
  // 房间可同时有椅子、沙发等对象：它们参与碰撞，但不能关闭所有职员桌的扩展入口。
  const growthItems = items.filter(item => supportedKind(item) || item.manualChainOrder)
  if (!growthItems.length) return []
  const children = [...growthItems.filter(item => item.manualParentId)]
  const idsInScope = new Set(items.map(item => item.id))
  const handles: ManualGrowthHandle[] = []
  for (const item of growthItems) {
    if (supportedKind(item) !== 'y' || hasSelectedProduct(item)) continue
    const geometry = yDeskGeometry(item.w, item.h)
    geometry.arms.forEach((arm, index) => {
      const anchorId = `y-arm-${index}`
      // The child's arm 0 mates with the port recorded on the parent.
      if (children.some(child => child.manualParentId === item.id && child.manualParentAnchorId === anchorId)
        || index === 0 && item.manualParentId && idsInScope.has(item.manualParentId)) return
      const world = worldYArm(item, arm)
      const growthTypes: ManualGrowthType[] = []
      if (growthPositionOpen(yStraightPreview(item, world), items)) growthTypes.push('straight')
      if (growthPositionOpen([yDeskAttachment(item, 'preview-y', world.anchor, world.axis)], items)) growthTypes.push('y')
      if (!growthTypes.length) return
      handles.push({ ...handle(item, anchorId, 'y-arm', 'pair', world.anchor, index), growthTypes })
    })
  }
  for (const unit of unitMap(items).values()) {
    const ordered = unit.filter(item => supportedKind(item) || item.manualChainOrder)
      .sort((a, b) => (a.manualChainOrder ?? a.manualPartIndex ?? 0) - (b.manualChainOrder ?? b.manualPartIndex ?? 0))
    const primary = ordered.find(item => !hasSelectedProduct(item))
    if (!primary) continue
    if (supportedKind(primary) === 'y') continue
    const ids = new Set(unit.map(item => item.id))
    const childAnchors = new Set(children.filter(child => child.manualParentId && ids.has(child.manualParentId) && !ids.has(child.id))
      .map(child => child.manualParentAnchorId))
    const chainItem = ordered[ordered.length - 1]!
    if (chainItem.manualChainOrder != null) {
      if (hasSelectedProduct(chainItem) || childAnchors.has('y-chain')) continue
      const terminal = worldYChainTerminal(chainItem)
      const growthTypes: ManualGrowthType[] = ['straight']
      if (growthPositionOpen([yDeskAttachment(chainItem, 'preview-y-chain', terminal.anchor, terminal.axis)], items)) growthTypes.push('y')
      handles.push({
        ...handle(chainItem, 'y-chain', 'y-chain', chainItem.manualChainOrder % 2 ? 'single' : 'pair', terminal.anchor),
        growthTypes,
      })
      continue
    }
    const pair = primary.manualUnitKind === 'pair' && unit.length > 1
    for (const direction of [-1, 1]) {
      const anchorId = direction < 0 ? 'row-left' : 'row-right'
      const delta = localVector(primary, direction * primary.w, 0)
      const combinations = growthCombinations(primary, items, combination => ordered.map((member, index) => {
        const origin = center(member)
        return positionedCopy(member, `preview-row-${index}`, { x: origin.x + delta.x, y: origin.y + delta.y },
          member.rotation, growthMirror(member, combination))
      }))
      if (!combinations.length) continue
      handles.push({
        ...handle(primary, anchorId, anchorId, pair ? 'pair' : 'single', localPoint(primary, direction * primary.w / 2, 0)),
        ...(supportedKind(primary) === 'l' ? { combinations } : {}),
      })
    }
    if (pair && supportedKind(primary) === 'l') for (const member of ordered) {
      for (const direction of [-1, 1]) {
        const anchorId = direction < 0 ? 'row-left' : 'row-right'
        const key = `${member.id}:${anchorId}`
        if (handles.some(entry => entry.key === key)) continue
        const delta = localVector(member, direction * member.w, 0), origin = center(member)
        const combinations = growthCombinations(member, items, combination => [positionedCopy(member, 'preview-l-single-row', {
          x: origin.x + delta.x, y: origin.y + delta.y,
        }, member.rotation, growthMirror(member, combination))])
        if (!combinations.length) continue
        handles.push({ ...handle(member, anchorId, anchorId, 'single', localPoint(member, direction * member.w / 2, 0)), combinations })
      }
    }
    // 直线对桌不能再叠第三件；L 的凹形占地允许每件继续向实际开放方向组合。
    if (!pair || supportedKind(primary) === 'l') for (const member of pair ? ordered : [primary]) {
      for (const anchorId of ['pair-back', 'pair-front'] as const) {
        const direction = anchorId === 'pair-back' ? -1 : 1
        const combinations = growthCombinations(member, items, combination => [positionedCopy(member, 'preview-pair',
          localPoint(member, 0, direction * member.h), pairGrowthRotation(member, combination), pairGrowthMirror(member, combination))])
        if (!combinations.length) continue
        handles.push({
          ...handle(member, anchorId, anchorId, 'single', localPoint(member, 0, direction * member.h / 2)),
          ...(supportedKind(member) === 'l' ? { combinations } : {}),
        })
      }
    }
  }
  // 已选品桌件仍参与组合结构与碰撞，但不提供扩展源；同组未选品桌件不受连坐。
  return handles.filter(handle => {
    const source = items.find(item => item.id === handle.sourceId)
    return !!source && !hasSelectedProduct(source)
  })
}

function clearAutomaticLayout(item: FurnitureObject) {
  return {
    ...item,
    productId: '', productSelection: undefined, layoutConfirmed: false,
    layoutGroupId: undefined, layoutClusterId: undefined, layoutRole: undefined,
    layoutSettings: undefined, mixedBundleId: undefined, layoutReference: undefined,
  }
}

function positionedCopy(source: FurnitureObject, id: string, point: { x: number, y: number }, rotation = source.rotation, mirrorX = source.mirrorX) {
  return {
    ...clearAutomaticLayout(source), id, x: point.x - source.w / 2, y: point.y - source.h / 2,
    rotation: normalizeAngle(rotation), ...(mirrorX == null ? { mirrorX: undefined } : { mirrorX }),
  } as FurnitureObject
}

function growthMirror(item: FurnitureObject, combination: ManualGrowthCombination = 'mirror') {
  return supportedKind(item) === 'l' && combination === 'mirror' ? !item.mirrorX : item.mirrorX
}

function pairGrowthRotation(item: FurnitureObject, combination: ManualGrowthCombination) {
  return item.rotation + (supportedKind(item) === 'l' && combination === 'same' ? 0 : 180)
}

/** rotate(180°) + mirrorX is a reflection through the horizontal joining edge. */
function pairGrowthMirror(item: FurnitureObject, combination: ManualGrowthCombination = 'mirror') {
  return supportedKind(item) === 'l' && combination === 'same' ? item.mirrorX : !item.mirrorX
}

function growthPositionOpen(candidates: FurnitureObject[], items: FurnitureObject[]) {
  return candidates.every(candidate => items.every(item => !furnitureIntersects(candidate, item)))
}

function growthCombinations(
  source: FurnitureObject, items: FurnitureObject[],
  build: (combination: ManualGrowthCombination) => FurnitureObject[],
): ManualGrowthCombination[] {
  const combinations: ManualGrowthCombination[] = supportedKind(source) === 'l' ? ['mirror', 'same'] : ['mirror']
  return combinations.filter(combination => growthPositionOpen(build(combination), items))
}

function manualPatch(item: FurnitureObject, groupId: string, unitIndex: number) {
  return {
    ...item, manualGroupId: groupId, manualUnitIndex: item.manualUnitIndex ?? unitIndex,
    manualUnitKind: item.manualUnitKind || 'single' as const, manualPartIndex: item.manualPartIndex ?? 0,
  }
}

export function planManualFurnitureGrowth(
  items: FurnitureObject[], requested: ManualGrowthHandle, count: number, idFactory: ManualFurnitureIdFactory,
  combination: ManualGrowthCombination = 'mirror', growthType: ManualGrowthType = 'straight',
): ManualGrowthPlan | string {
  if (!Number.isInteger(count) || count < 1 || count > MAX_GROWTH_COUNT) return '数量需为 1–50 的整数'
  const current = manualFurnitureGrowthHandles(items).find(entry => entry.key === requested.key)
  const source = items.find(item => item.id === requested.sourceId)
  if (!current || !source) return '扩展位置已变化，请重新选择'
  if (current.combinations && !current.combinations.includes(combination)) return '该组合方式与现有家具重叠，请换一种组合方式'
  if (current.growthTypes && !current.growthTypes.includes(growthType)) return '该桌型无法放入当前位置，请更换桌型'
  if (supportedKind(source) !== 'l' && (current.kind === 'pair-back' || current.kind === 'pair-front') && count !== 1) return '对桌方向一次只能形成一组'
  const updates = new Map<string, FurnitureObject>()
  const additions: FurnitureObject[] = []
  const groupId = source.manualGroupId || idFactory('mg')
  let nextUnitIndex = Math.max(0, ...items.map(item => item.manualUnitIndex ?? 0)) + 1
  const patch = (item: FurnitureObject) => updates.set(item.id, item)
  const sourceUnitId = source.manualUnitId || idFactory('mu')
  if (supportedKind(source) !== 'y' && !source.manualChainOrder) {
    patch(manualPatch({ ...source, manualGroupId: groupId, manualUnitId: sourceUnitId }, groupId, 0))
  } else if (!source.manualGroupId) patch({ ...source, manualGroupId: groupId })

  if (current.kind === 'pair-back' || current.kind === 'pair-front') {
    const direction = current.kind === 'pair-back' ? -1 : 1
    const step = localVector(source, 0, direction * source.h)
    let parent = updates.get(source.id) || source
    let parentCenter = center(parent)
    for (let index = 0; index < count; index++) {
      const extendCurrentUnit = index === 0 && source.manualUnitKind !== 'pair'
      const childUnitId = extendCurrentUnit ? sourceUnitId : idFactory('mu')
      const childUnitIndex = extendCurrentUnit ? source.manualUnitIndex ?? 0 : nextUnitIndex++
      if (extendCurrentUnit) patch({ ...parent, manualUnitKind: 'pair', manualPartIndex: 0 })
      const point = { x: parentCenter.x + step.x, y: parentCenter.y + step.y }
      const child = positionedCopy(parent, idFactory('f'), point,
        pairGrowthRotation(parent, combination), pairGrowthMirror(parent, combination))
      const addition = attachManualFurnitureSideContact(items.concat(additions), {
        ...child, manualGroupId: groupId, manualUnitId: childUnitId, manualUnitIndex: childUnitIndex,
        manualUnitKind: extendCurrentUnit ? 'pair' as const : 'single' as const,
        manualPartIndex: extendCurrentUnit ? 1 : 0,
        manualParentId: parent.id, manualParentAnchorId: current.kind,
        manualChainOrder: undefined, manualFlowAngle: undefined, manualFlowStepMm: undefined,
      })
      additions.push(addition)
      parent = addition
      parentCenter = point
    }
  } else if (current.kind === 'row-left' || current.kind === 'row-right') {
    const direction = current.anchorId === 'row-left' ? -1 : 1
    if (current.unitKind === 'single') {
      let parent = updates.get(source.id) || source
      const step = localVector(source, direction * source.w, 0)
      let parentCenter = center(parent)
      for (let index = 1; index <= count; index++) {
        const point = { x: parentCenter.x + step.x, y: parentCenter.y + step.y }
        const child = positionedCopy(parent, idFactory('f'), point, parent.rotation, growthMirror(parent, combination))
        additions.push({
          ...child, manualGroupId: groupId, manualUnitId: idFactory('mu'), manualUnitIndex: nextUnitIndex++,
          manualUnitKind: 'single', manualPartIndex: 0, manualParentId: parent.id, manualParentAnchorId: current.anchorId,
          manualChainOrder: undefined, manualFlowAngle: undefined, manualFlowStepMm: undefined,
        })
        parent = child
        parentCenter = point
      }
    } else {
      const unit = unitMap(items).get(source.manualUnitId || `item:${source.id}`) || [source]
      const ordered = [...unit].sort((a, b) => (a.manualPartIndex ?? 0) - (b.manualPartIndex ?? 0))
      let parentIds = ordered.map(member => member.id)
      let previousUnit = ordered
      const delta = localVector(source, direction * source.w, 0)
      for (let index = 1; index <= count; index++) {
        const unitId = idFactory('mu'), unitIndex = nextUnitIndex++
        const nextUnit: FurnitureObject[] = []
        for (const [partIndex, member] of previousUnit.entries()) {
          const origin = center(member)
          const child = positionedCopy(member, idFactory('f'), { x: origin.x + delta.x, y: origin.y + delta.y }, member.rotation, growthMirror(member, combination))
          const addition = {
            ...child, manualGroupId: groupId, manualUnitId: unitId, manualUnitIndex: unitIndex,
            manualUnitKind: 'pair' as const, manualPartIndex: partIndex, manualParentId: parentIds[partIndex], manualParentAnchorId: current.anchorId,
            manualChainOrder: undefined, manualFlowAngle: undefined, manualFlowStepMm: undefined,
          }
          additions.push(addition)
          nextUnit.push(addition)
        }
        parentIds = nextUnit.map(item => item.id)
        previousUnit = nextUnit
      }
    }
  } else if ((current.kind === 'y-arm' || current.kind === 'y-chain') && growthType === 'y') {
    let parent = source
    let parentAnchor = current.anchorId
    let world = current.kind === 'y-arm'
      ? worldYArm(source, yDeskGeometry(source.w, source.h).arms[current.armIndex!]!)
      : worldYChainTerminal(source)
    for (let index = 0; index < count; index++) {
      const child = yDeskAttachment(parent, idFactory('f'), world.anchor, world.axis)
      Object.assign(child, {
        manualGroupId: groupId, manualUnitId: idFactory('mu'), manualUnitIndex: nextUnitIndex++,
        manualUnitKind: 'single' as const, manualPartIndex: 0,
        manualParentId: parent.id, manualParentAnchorId: parentAnchor,
      })
      additions.push(child)
      parent = child
      parentAnchor = 'y-arm-1'
      world = worldYArm(parent, yDeskGeometry(parent.w, parent.h).arms[1]!)
    }
  } else if (current.kind === 'y-arm') {
    const arm = yDeskGeometry(source.w, source.h).arms[current.armIndex!]!
    const world = worldYArm(source, arm)
    const angle = Math.atan2(world.axis.y, world.axis.x) * 180 / Math.PI
    const template = furnitureById.get('desk-straight-desk-only')!
    const chain: FurnitureObject[] = []
    let parentId = source.id
    const total = count * 2
    for (let order = 1; order <= total; order++) {
      const pairIndex = Math.floor((order - 1) / 2), partIndex = (order - 1) % 2
      const radial = template.widthMm * (pairIndex + 0.5)
      const lateral = (partIndex === 0 ? -1 : 1) * template.depthMm / 2
      const id = idFactory('f')
      const base: FurnitureObject = {
        id, kind: 'furniture', zoneId: source.zoneId, productId: '',
        x: world.anchor.x + world.axis.x * radial + world.edge.x * lateral - template.widthMm / 2,
        y: world.anchor.y + world.axis.y * radial + world.edge.y * lateral - template.depthMm / 2,
        w: template.widthMm, h: template.depthMm, rotation: normalizeAngle(angle + partIndex * 180),
        mirrorX: partIndex === 0 ? undefined : true,
        label: template.name, furnitureTemplateId: template.id, layoutConfirmed: false,
        manualGroupId: groupId, manualChainOrder: order, manualFlowAngle: angle, manualFlowStepMm: template.widthMm,
        manualParentId: parentId, manualParentAnchorId: order === 1 ? current.anchorId : 'y-chain',
      }
      chain.push(base)
      additions.push(base)
      parentId = id
    }
    assignChainUnits(chain, idFactory, () => nextUnitIndex++)
  } else {
    let terminal = source
    const chain: FurnitureObject[] = [{ ...terminal }]
    while (terminal.manualChainOrder && terminal.manualChainOrder > 1 && terminal.manualParentId) {
      const parent = items.find(item => item.id === terminal.manualParentId)
      if (!parent?.manualChainOrder) break
      chain.unshift({ ...parent })
      terminal = parent
    }
    const lastOrder = source.manualChainOrder || 1
    const total = current.unitKind === 'pair' ? count * 2 : count
    const flowAngle = source.manualFlowAngle ?? 0
    const angle = flowAngle * Math.PI / 180
    const axis = { x: Math.cos(angle), y: Math.sin(angle) }
    const edge = worldYChainEdge(source)
    const step = source.manualFlowStepMm || source.w
    const sourcePairIndex = Math.floor((lastOrder - 1) / 2), sourcePart = (lastOrder - 1) % 2
    const sourceCenter = center(source), sourceLateral = (sourcePart === 0 ? -1 : 1) * source.h / 2
    const anchor = {
      x: sourceCenter.x - axis.x * step * (sourcePairIndex + 0.5) - edge.x * sourceLateral,
      y: sourceCenter.y - axis.y * step * (sourcePairIndex + 0.5) - edge.y * sourceLateral,
    }
    const baseMirror = sourcePart === 0 ? source.mirrorX : !source.mirrorX
    const baseRotation = sourcePart === 0 ? source.rotation : source.rotation - 180
    let parent = source
    for (let offset = 1; offset <= total; offset++) {
      const order = lastOrder + offset
      const pairIndex = Math.floor((order - 1) / 2), partIndex = (order - 1) % 2
      const radial = step * (pairIndex + 0.5), lateral = (partIndex === 0 ? -1 : 1) * source.h / 2
      const id = idFactory('f')
      const child = positionedCopy(source, id, {
        x: anchor.x + axis.x * radial + edge.x * lateral,
        y: anchor.y + axis.y * radial + edge.y * lateral,
      }, baseRotation + partIndex * 180, partIndex === 0 ? baseMirror : !baseMirror)
      child.manualGroupId = groupId
      child.manualChainOrder = order
      child.manualFlowAngle = source.manualFlowAngle
      child.manualFlowStepMm = step
      child.manualParentId = parent.id
      child.manualParentAnchorId = 'y-chain'
      chain.push(child)
      additions.push(child)
      parent = child
    }
    assignChainUnits(chain, idFactory, () => nextUnitIndex++)
    for (const item of chain) if (items.some(sourceItem => sourceItem.id === item.id)) updates.set(item.id, { ...item })
  }

  const scopeIds = new Set(items.map(item => item.id))
  const additionIds = new Set(additions.map(item => item.id))
  const combined = items.map(item => updates.get(item.id) || item).concat(additions)
  const normalized = normalizeManualFurnitureGroups(combined)
  return {
    groupId,
    updates: normalized.filter(item => scopeIds.has(item.id)),
    additions: normalized.filter(item => additionIds.has(item.id)),
  }
}

function assignChainUnits(chain: FurnitureObject[], idFactory: ManualFurnitureIdFactory, nextUnitIndex: () => number) {
  for (const item of chain) {
    const order = item.manualChainOrder || 0
    if (order % 2 === 1) {
      item.manualUnitId ||= idFactory('mu')
      item.manualUnitIndex ??= nextUnitIndex()
      item.manualUnitKind = chain.some(candidate => candidate.manualChainOrder === order + 1) ? 'pair' : 'single'
      item.manualPartIndex = 0
    } else {
      const previous = chain.find(candidate => candidate.manualChainOrder === order - 1)
      item.manualUnitId = previous?.manualUnitId || item.manualUnitId || idFactory('mu')
      item.manualUnitIndex = previous?.manualUnitIndex ?? item.manualUnitIndex ?? nextUnitIndex()
      item.manualUnitKind = 'pair'
      item.manualPartIndex = 1
    }
  }
}
