import type { FurnitureObject } from '~/types/office'
import type { FurnitureProductGroup } from '~/utils/furnitureProductGroups'
import { manualFurnitureWholeGroupSelected, mirrorManualFurnitureItems, rotateManualFurnitureItems } from '~/utils/manualFurnitureGroup'

function productGroupMembers(items: FurnitureObject[], group: FurnitureProductGroup) {
  return items.filter(item => group.includes(item.id))
}

/** 产品组合成员按各自包围盒中心刚体旋转；仅返回命中组合的成员。 */
export function rotateProductGroupItems(items: FurnitureObject[], groups: FurnitureProductGroup[], angleDeg: number) {
  const transformed = new Map<string, FurnitureObject>()
  for (const group of groups) {
    const members = productGroupMembers(items, group)
    if (members.length < 2) continue
    for (const item of rotateManualFurnitureItems(members, angleDeg)) transformed.set(item.id, item)
  }
  return transformed
}

/** 产品组合成员沿各自包围盒中轴整体镜像；仅返回命中组合的成员。 */
export function mirrorProductGroupItems(items: FurnitureObject[], groups: FurnitureProductGroup[], axis: 'x' | 'y') {
  const transformed = new Map<string, FurnitureObject>()
  for (const group of groups) {
    const members = productGroupMembers(items, group)
    if (members.length < 2) continue
    for (const item of mirrorManualFurnitureItems(members, axis)) transformed.set(item.id, item)
  }
  return transformed
}

/**
 * 产品组合按各自包围盒中心刚体旋转；其余选中项沿用原有逐件原地旋转语义。
 * 手动组是否完整须对照当前楼层全部家具判断，避免部分选中被误判为整组。
 */
export function rotateFurnitureItemsWithProductGroups(
  items: FurnitureObject[],
  current: FurnitureObject[],
  groups: FurnitureProductGroup[],
  angleDeg: number,
) {
  const transformed = rotateProductGroupItems(items, groups, angleDeg)
  const rest = items.filter(item => !transformed.has(item.id))
  if (rest.length) {
    const wholeManualGroup = manualFurnitureWholeGroupSelected(rest.map(item => item.id), current)
    const rotatedRest = wholeManualGroup
      ? rotateManualFurnitureItems(rest, angleDeg)
      : rest.map(item => ({ ...item, rotation: ((item.rotation + angleDeg) % 360 + 360) % 360 }))
    for (const item of rotatedRest) transformed.set(item.id, item)
  }
  return items.map(item => transformed.get(item.id)!)
}

/**
 * 产品组合沿各自包围盒中轴整体镜像；其余选中项沿用原有逐件镜像语义。
 * 手动组是否完整须对照当前楼层全部家具判断，避免部分选中被误判为整组。
 */
export function mirrorFurnitureItemsWithProductGroups(
  items: FurnitureObject[],
  current: FurnitureObject[],
  groups: FurnitureProductGroup[],
  axis: 'x' | 'y',
) {
  const transformed = mirrorProductGroupItems(items, groups, axis)
  const rest = items.filter(item => !transformed.has(item.id))
  if (rest.length) {
    const wholeManualGroup = manualFurnitureWholeGroupSelected(rest.map(item => item.id), current)
    const mirroredRest = wholeManualGroup
      ? mirrorManualFurnitureItems(rest, axis)
      : rest.map(item => ({
        ...item,
        rotation: (360 - item.rotation) % 360,
        ...(axis === 'y' ? { mirrorY: !item.mirrorY } : { mirrorX: !item.mirrorX }),
      }))
    for (const item of mirroredRest) transformed.set(item.id, item)
  }
  return items.map(item => transformed.get(item.id)!)
}
