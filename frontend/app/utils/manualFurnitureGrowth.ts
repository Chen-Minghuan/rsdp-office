import type { FurnitureObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { attachManualFurnitureSideContact, continuationPairTemplate, lPairMergeFromDesks, normalizeManualFurnitureGroups, straightPairMerge, type ManualFurnitureIdFactory } from './manualFurnitureGroup'
import { yDeskGeometry, type YDeskArm } from './yDeskGeometry'
import { furnitureIntersects } from './meetingFurnitureCollision'
import { rotatedFurnitureFootprint } from './layoutConstraints'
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
  if (id === 'desk-l' || id === 'desk-screen-l' || id === 'desk-l-pair') return 'l'
  if (id === 'desk-straight') return 'straight'
  if (id === 'desk-four-hidden' || id === 'desk-four-open') return 'four'
  if (id === 'desk-pair') return 'pair-desk'
  return ''
}

/** 四人桌左右新增的续桌是对桌；对桌自身扩展仍复制对桌。 */
function rowContinuationTemplate(source: FurnitureObject) {
  if (supportedKind(source) !== 'four') return null
  return continuationPairTemplate(source)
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

/*** 行/对桌扩展加号固定在家具旋转后外接框的上/下/左/右中点，不随家具角度歪斜。 */
function fixedHandlePoint(source: FurnitureObject, kind: ManualGrowthAnchor, fallback: { x: number, y: number }) {
  if (!['row-left', 'row-right', 'pair-back', 'pair-front'].includes(kind)) return fallback
  const rect = rotatedFurnitureFootprint(source)
  const centerX = rect.x + rect.w / 2, centerY = rect.y + rect.h / 2
  if (kind === 'row-left') return { x: rect.x, y: centerY }
  if (kind === 'row-right') return { x: rect.x + rect.w, y: centerY }
  if (kind === 'pair-back') return { x: centerX, y: rect.y }
  return { x: centerX, y: rect.y + rect.h }
}

function handle(source: FurnitureObject, anchorId: string, kind: ManualGrowthAnchor, unitKind: 'single' | 'pair', point: { x: number, y: number }, armIndex?: number): ManualGrowthHandle {
  const fixed = fixedHandlePoint(source, kind, point)
  return {
    key: kind === 'y-arm' ? `${source.id}:y-arm:${armIndex}` : `${source.id}:${anchorId}`,
    sourceId: source.id, anchorId, kind, unitKind, x: fixed.x, y: fixed.y,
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
  const template = continuationPairTemplate(source)
  const angle = Math.atan2(world.axis.y, world.axis.x) * 180 / Math.PI
  const radial = template.widthMm / 2
  return [{
    ...clearAutomaticLayout(source), id: 'preview-y-straight',
    w: template.widthMm, h: template.depthMm,
    x: world.anchor.x + world.axis.x * radial - template.widthMm / 2,
    y: world.anchor.y + world.axis.y * radial - template.depthMm / 2,
    rotation: normalizeAngle(angle), mirrorX: undefined, mirrorY: undefined,
    furnitureTemplateId: template.id, label: template.name, wingWidthMm: undefined,
    ...(template.heightMm ? { heightMm: template.heightMm } : {}), moduleSnapshot: undefined,
  } as FurnitureObject]
}

function yPairAttachment(
  source: FurnitureObject, id: string, point: { x: number, y: number }, flowAngle: number,
  template: ReturnType<typeof continuationPairTemplate>, parentId: string, parentAnchorId: string,
  chainOrder: number, step: number,
): FurnitureObject {
  return {
    ...clearAutomaticLayout(source), id,
    x: point.x - template.widthMm / 2, y: point.y - template.depthMm / 2,
    w: template.widthMm, h: template.depthMm,
    rotation: normalizeAngle(flowAngle), mirrorX: undefined, mirrorY: undefined,
    furnitureTemplateId: template.id, label: template.name, wingWidthMm: undefined,
    ...(template.heightMm ? { heightMm: template.heightMm } : {}), moduleSnapshot: undefined,
    manualChainOrder: chainOrder, manualFlowAngle: flowAngle, manualFlowStepMm: step,
    manualParentId: parentId, manualParentAnchorId: parentAnchorId,
  } as FurnitureObject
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
  const chainCenter = center(item)
  if (supportedKind(item) === 'pair-desk') {
    return { anchor: { x: chainCenter.x + axis.x * step / 2, y: chainCenter.y + axis.y * step / 2 }, axis }
  }
  const edge = worldYChainEdge(item)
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
      handles.push({ ...handle(item, anchorId, 'y-arm', 'single', world.anchor, index), growthTypes })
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
        ...handle(chainItem, 'y-chain', 'y-chain', 'single', terminal.anchor),
        growthTypes,
      })
      continue
    }
    const pair = primary.manualUnitKind === 'pair' && unit.length > 1
    const kind = supportedKind(primary)
    const continuation = rowContinuationTemplate(primary)
    for (const direction of [-1, 1]) {
      const anchorId = direction < 0 ? 'row-left' : 'row-right'
      const delta = localVector(primary, direction * (continuation ? (primary.w + continuation.widthMm) / 2 : primary.w), 0)
      const combinations = growthCombinations(primary, items, combination => ordered.map((member, index) => {
        const origin = center(member)
        if (continuation) {
          const memberDelta = localVector(member, direction * (member.w + continuation.widthMm) / 2, 0)
          return rowChildAt(member, `preview-row-${index}`, { x: origin.x + memberDelta.x, y: origin.y + memberDelta.y },
            continuation, growthMirror(member, combination))
        }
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
    // 直线对桌不能再叠第三件；L 的凹形占地允许每件继续向实际开放方向组合。四人桌与对桌只允许左右扩展。
    if (['straight', 'l'].includes(kind) && (!pair || kind === 'l')) for (const member of pair ? ordered : [primary]) {
      for (const anchorId of ['pair-back', 'pair-front'] as const) {
        const direction = anchorId === 'pair-back' ? -1 : 1
        if (supportedKind(member) === 'straight') {
          const merged = straightPairMerge(member, direction)
          if (!items.every(item => item.id === member.id || !furnitureIntersects(merged, item))) continue
          handles.push(handle(member, anchorId, anchorId, 'single', localPoint(member, 0, direction * member.h / 2)))
          continue
        }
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

/** 续桌可使用不同于来源的模板（四人桌 → 对桌）；尺寸按实际子模板落位。 */
function rowChildAt(source: FurnitureObject, id: string, point: { x: number, y: number }, replacement: ReturnType<typeof furnitureById.get> | null, mirrorX = source.mirrorX) {
  if (!replacement) return positionedCopy(source, id, point, source.rotation, mirrorX)
  const w = replacement.widthMm, h = replacement.depthMm
  return {
    ...clearAutomaticLayout(source), id, x: point.x - w / 2, y: point.y - h / 2, w, h,
    rotation: normalizeAngle(source.rotation), ...(mirrorX == null ? { mirrorX: undefined } : { mirrorX }),
    furnitureTemplateId: replacement.id, label: replacement.name,
    ...(replacement.heightMm ? { heightMm: replacement.heightMm } : {}), moduleSnapshot: undefined,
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
    if (supportedKind(source) === 'straight') {
      const merged = straightPairMerge(source, direction)
      const standalone = !source.manualGroupId && !source.manualUnitId && !source.manualParentId
      patch(standalone
        ? {
          ...merged, manualGroupId: undefined, manualUnitId: undefined, manualUnitIndex: undefined,
          manualUnitKind: undefined, manualPartIndex: undefined, manualParentId: undefined,
          manualParentAnchorId: undefined, manualDeskRole: undefined,
        }
        : { ...merged, manualGroupId: groupId, manualUnitId: sourceUnitId, manualUnitKind: 'single', manualPartIndex: 0 })
      const scopeIds = new Set(items.map(item => item.id))
      const combined = items.map(item => updates.get(item.id) || item)
      const normalized = normalizeManualFurnitureGroups(combined)
      return {
        groupId,
        updates: normalized.filter(item => scopeIds.has(item.id)),
        additions: [],
      }
    }
    const step = localVector(source, 0, direction * source.h)
    let parent = updates.get(source.id) || source
    let parentCenter = center(parent)
    const sourceUnit = unitMap(items).get(source.manualUnitId || `item:${source.id}`) || [source]
    const mergeableSingle = supportedKind(source) === 'l' && sourceUnit.length === 1 && source.manualUnitKind !== 'pair'
    for (let index = 0; index < count; index++) {
      const extendCurrentUnit = index === 0 && source.manualUnitKind !== 'pair'
      const childUnitId = extendCurrentUnit ? sourceUnitId : idFactory('mu')
      const childUnitIndex = extendCurrentUnit ? source.manualUnitIndex ?? 0 : nextUnitIndex++
      if (extendCurrentUnit) patch({ ...parent, manualUnitKind: 'pair', manualPartIndex: 0 })
      const point = { x: parentCenter.x + step.x, y: parentCenter.y + step.y }
      const child = positionedCopy(parent, idFactory('f'), point,
        pairGrowthRotation(parent, combination), pairGrowthMirror(parent, combination))
      if (index === 0 && count === 1 && mergeableSingle) {
        const merged = lPairMergeFromDesks(source, child)
        if (merged) {
          const standalone = !source.manualGroupId && !source.manualUnitId && !source.manualParentId
          patch(standalone
            ? {
              ...merged, manualGroupId: undefined, manualUnitId: undefined, manualUnitIndex: undefined,
              manualUnitKind: undefined, manualPartIndex: undefined, manualParentId: undefined,
              manualParentAnchorId: undefined, manualDeskRole: undefined,
            }
            : { ...merged, manualGroupId: groupId, manualUnitId: sourceUnitId, manualUnitKind: 'single', manualPartIndex: 0 })
          break
        }
      }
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
      let parentCenter = center(parent)
      const flow = localVector(source, direction, 0)
      const sourceUnit = unitMap(items).get(source.manualUnitId || `item:${source.id}`) || [source]
      const mergeableSingle = supportedKind(source) === 'l' && sourceUnit.length === 1 && source.manualUnitKind !== 'pair'
      if (mergeableSingle && combination === 'mirror' && count > 1) {
        const nodes: FurnitureObject[] = [source]
        for (let index = 1; index <= count; index++) {
          const point = { x: parentCenter.x + flow.x * source.w * index, y: parentCenter.y + flow.y * source.w * index }
          const child = rowChildAt(parent, idFactory('f'), point, null, growthMirror(parent, combination))
          nodes.push(child)
          parent = child
        }
        const modules: FurnitureObject[] = []
        for (let index = 0; index < nodes.length;) {
          const first = nodes[index]!, second = nodes[index + 1]
          const merged = second ? lPairMergeFromDesks(first, second) : null
          if (merged) {
            modules.push({ ...merged, id: first.id })
            index += 2
          } else {
            modules.push(first)
            index += 1
          }
        }
        let previousId: string | undefined
        modules.forEach((module, index) => {
          const item: FurnitureObject = {
            ...module,
            manualGroupId: groupId,
            manualUnitId: index === 0 ? sourceUnitId : idFactory('mu'),
            manualUnitIndex: index === 0 ? source.manualUnitIndex ?? 0 : nextUnitIndex++,
            manualUnitKind: 'single',
            manualPartIndex: 0,
            manualParentId: index === 0 ? source.manualParentId : previousId,
            manualParentAnchorId: index === 0 ? source.manualParentAnchorId : current.anchorId,
            manualDeskRole: index === 0 ? source.manualDeskRole : undefined,
            manualChainOrder: undefined,
            manualFlowAngle: undefined,
            manualFlowStepMm: undefined,
          }
          if (index === 0) patch(item)
          else additions.push(item)
          previousId = item.id
        })
      } else for (let index = 1; index <= count; index++) {
        const replacement = rowContinuationTemplate(parent)
        const childWidth = replacement?.widthMm ?? parent.w
        const distance = parent.w / 2 + childWidth / 2
        const point = { x: parentCenter.x + flow.x * distance, y: parentCenter.y + flow.y * distance }
        const child = rowChildAt(parent, idFactory('f'), point, replacement, growthMirror(parent, combination))
        if (index === 1 && count === 1 && mergeableSingle) {
          const merged = lPairMergeFromDesks(source, child)
          if (merged) {
            const standalone = !source.manualGroupId && !source.manualUnitId && !source.manualParentId
            patch(standalone
              ? {
                ...merged, manualGroupId: undefined, manualUnitId: undefined, manualUnitIndex: undefined,
                manualUnitKind: undefined, manualPartIndex: undefined, manualParentId: undefined,
                manualParentAnchorId: undefined, manualDeskRole: undefined,
              }
              : { ...merged, manualGroupId: groupId, manualUnitId: sourceUnitId, manualUnitKind: 'single', manualPartIndex: 0 })
            break
          }
        }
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
    const flowAngle = Math.atan2(world.axis.y, world.axis.x) * 180 / Math.PI
    const template = continuationPairTemplate(source)
    const step = template.widthMm
    let parent = source
    let parentAnchor = current.anchorId
    for (let index = 1; index <= count; index++) {
      const radial = step * (index - 0.5)
      const point = { x: world.anchor.x + world.axis.x * radial, y: world.anchor.y + world.axis.y * radial }
      const child = yPairAttachment(source, idFactory('f'), point, flowAngle, template, parent.id, parentAnchor, index, step)
      Object.assign(child, {
        manualGroupId: groupId, manualUnitId: idFactory('mu'), manualUnitIndex: nextUnitIndex++,
        manualUnitKind: 'single' as const, manualPartIndex: 0,
      })
      additions.push(child)
      parent = child
      parentAnchor = 'y-chain'
    }
  } else {
    const legacyTail = supportedKind(source) === 'straight'
    const flowAngle = source.manualFlowAngle ?? source.rotation
    const radians = flowAngle * Math.PI / 180
    const axis = { x: Math.cos(radians), y: Math.sin(radians) }
    const template = continuationPairTemplate(source)
    const step = template.widthMm
    const sourceCenter = center(source)
    let tailCenter = sourceCenter
    if (legacyTail) {
      const edge = worldYChainEdge(source)
      const lastOrder = source.manualChainOrder || 1
      const lateral = ((lastOrder - 1) % 2 === 0 ? -1 : 1) * source.h / 2
      tailCenter = { x: sourceCenter.x - edge.x * lateral, y: sourceCenter.y - edge.y * lateral }
    }
    const lastOrder = source.manualChainOrder || 1
    let parent = source
    for (let offset = 1; offset <= count; offset++) {
      const point = { x: tailCenter.x + axis.x * step * offset, y: tailCenter.y + axis.y * step * offset }
      const child = yPairAttachment(source, idFactory('f'), point, flowAngle, template, parent.id, 'y-chain', lastOrder + offset, step)
      Object.assign(child, {
        manualGroupId: groupId, manualUnitId: idFactory('mu'), manualUnitIndex: nextUnitIndex++,
        manualUnitKind: 'single' as const, manualPartIndex: 0,
      })
      additions.push(child)
      parent = child
    }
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
