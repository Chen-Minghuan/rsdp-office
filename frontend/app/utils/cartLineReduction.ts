import type { CartItem, FurnitureObject, OfficeObject, ZoneObject } from '~/types/office'
import { clearZoneStructuralPatch } from './spatial/zoneContent'

export interface CartLineReductionPlan {
  nextCart: CartItem[]
  toDelete: CartItem[]
  toUpdate: Array<{ line: CartItem, qty: number }>
}

/**
 * 家具删除/清空时的购物车同步计划：按被移除家具对每行的引用数扣减，
 * 行数量耗尽才整行删除；未关联的行保持不变。同一行被多件家具共享时只扣减对应数量。
 */
export function planCartLineReduction(cart: CartItem[], items: FurnitureObject[]): CartLineReductionPlan {
  const referenced = new Map<string, number>()
  for (const item of items) {
    const lineId = item.productSelection?.cartLineId
    if (lineId && item.productId) referenced.set(lineId, (referenced.get(lineId) || 0) + 1)
  }
  const toDelete: CartItem[] = []
  const toUpdate: Array<{ line: CartItem, qty: number }> = []
  const nextCart = cart.flatMap((line) => {
    const deduction = referenced.get(line.id) || 0
    if (!deduction) return [line]
    if (line.qty > deduction) {
      toUpdate.push({ line, qty: line.qty - deduction })
      return [{ ...line, qty: line.qty - deduction }]
    }
    toDelete.push(line)
    return []
  })
  return { nextCart, toDelete, toUpdate }
}

interface ZoneLineContext {
  furnitureByLine: Map<string, FurnitureObject[]>
  zones: Map<string, ZoneObject>
  affectedRows: Map<string, CartItem>
}

/** 收集家具对购物车行的引用以及受影响行（所属空间或引用家具位于待清理空间）。 */
function zoneLineContext(objects: OfficeObject[], cart: CartItem[], excludedIds: ReadonlySet<string>): ZoneLineContext {
  const furnitureByLine = new Map<string, FurnitureObject[]>()
  const zones = new Map(objects.filter(object => object.kind === 'zone').map(zone => [zone.id, zone]))
  for (const object of objects) {
    if (object.kind !== 'furniture' || !object.productId || !object.productSelection?.cartLineId) continue
    const id = object.productSelection.cartLineId
    const items = furnitureByLine.get(id) ?? []
    items.push(object)
    furnitureByLine.set(id, items)
  }
  const affectedRows = new Map<string, CartItem>()
  for (const line of cart) {
    const ownerAffected = !!line.zoneId && excludedIds.has(line.zoneId)
    const furnitureAffected = furnitureByLine.get(line.id)?.some(item => item.productId === line.productId && excludedIds.has(item.zoneId))
    if (ownerAffected || furnitureAffected) affectedRows.set(line.id, line)
  }
  return { furnitureByLine, zones, affectedRows }
}

/** 按排除空间拆分/扣减受影响的共享购物车行，并返回保留家具需要重绑的行 ID。 */
function resolveCartLines(
  cart: CartItem[],
  context: ZoneLineContext,
  excluded: ReadonlySet<string>,
  newLineId: () => string,
) {
  const bindings = new Map<string, string>()
  const nextCart = cart.flatMap(line => {
    if (!context.affectedRows.has(line.id)) return [line]
    const references = (context.furnitureByLine.get(line.id) || []).filter(item => item.productId === line.productId)
    const groups = new Map<string, FurnitureObject[]>()
    let removed = 0
    for (const item of references) {
      if (excluded.has(item.zoneId)) { removed++; continue }
      if (!context.zones.has(item.zoneId)) continue
      const items = groups.get(item.zoneId) ?? []
      items.push(item)
      groups.set(item.zoneId, items)
    }
    const ownerDeleted = !!line.zoneId && excluded.has(line.zoneId)
    const quantity = Math.max(0, line.qty - removed)
    if (!groups.size) return !ownerDeleted && quantity > 0 ? [{ ...line, qty: quantity }] : []
    const linkedCount = [...groups.values()].reduce((sum, items) => sum + items.length, 0)
    if (quantity < linkedCount) throw new Error('共享选品数量不足，请先核对全案清单')
    const keepId = line.zoneId && groups.has(line.zoneId) ? line.zoneId : groups.keys().next().value!
    const next = [...groups].map(([zoneId, items]) => {
      const id = zoneId === keepId ? line.id : newLineId()
      for (const item of items) bindings.set(item.id, id)
      return { ...line, id, zoneId, zoneName: context.zones.get(zoneId)!.name, qty: items.length }
    })
    const surplus = quantity - linkedCount
    if (!ownerDeleted && surplus) {
      const ownerRow = next.find(row => row.zoneId === line.zoneId)
      if (ownerRow) ownerRow.qty += surplus
      else next.push({ ...line, id: newLineId(), qty: surplus })
    }
    return next
  })
  return { bindings, nextCart }
}

function rebindFurnitureCartLine(object: OfficeObject, bindings: ReadonlyMap<string, string>): OfficeObject {
  if (object.kind !== 'furniture' || !object.productSelection) return object
  const lineId = bindings.get(object.id)
  return lineId && lineId !== object.productSelection.cartLineId
    ? { ...object, productSelection: { ...object.productSelection, cartLineId: lineId } }
    : object
}

function restoreZoneCart(objects: OfficeObject[], cart: CartItem[], context: ZoneLineContext, newLineId: () => string) {
  const { bindings, nextCart } = resolveCartLines(cart, context, new Set(), newLineId)
  return { objects: objects.map(object => rebindFurnitureCartLine(object, bindings)), cart: nextCart }
}

/** 恢复被清空的空间内容时，按原有家具归属重建受影响的共享行。 */
export function planZoneCartRestore(objects: OfficeObject[], cart: CartItem[], zoneIds: ReadonlySet<string>, newLineId: () => string) {
  return restoreZoneCart(objects, cart, zoneLineContext(objects, cart, zoneIds), newLineId)
}

/** 删除空间及其选品时，按保留家具的实际房间拆分所有受影响的共享行。 */
export function planZoneDeletion(objects: OfficeObject[], cart: CartItem[], deletedIds: ReadonlySet<string>, newLineId: () => string) {
  const context = zoneLineContext(objects, cart, deletedIds)
  const { bindings, nextCart } = resolveCartLines(cart, context, deletedIds, newLineId)
  const nextObjects = objects.filter(object => !deletedIds.has(object.kind === 'zone' ? object.id : object.zoneId || ''))
    .map(object => rebindFurnitureCartLine(object, bindings))
  return { next: { objects: nextObjects, cart: nextCart }, undo: restoreZoneCart(objects, cart, context, newLineId) }
}

/**
 * 清空空间结构类对象：移除家具、空间自有购物车行，并拆分/扣减共享行；
 * 空间本身保留但清空障碍/布置区/设施/通道，批注/箭头/参考图/测距不受影响。
 */
export function planZoneContentClear(
  objects: OfficeObject[],
  cart: CartItem[],
  zoneIds: ReadonlySet<string> | string[],
  newLineId: () => string,
) {
  const excluded = zoneIds instanceof Set ? zoneIds : new Set(zoneIds)
  const context = zoneLineContext(objects, cart, excluded)
  const { bindings, nextCart } = resolveCartLines(cart, context, excluded, newLineId)
  const removedFurniture: FurnitureObject[] = []
  const nextObjects: OfficeObject[] = []
  for (const object of objects) {
    if (object.kind === 'zone') {
      nextObjects.push(excluded.has(object.id) ? { ...object, ...clearZoneStructuralPatch(object) } : object)
    } else if (object.kind === 'furniture' && excluded.has(object.zoneId)) {
      removedFurniture.push(object)
    } else {
      nextObjects.push(rebindFurnitureCartLine(object, bindings))
    }
  }
  return { objects: nextObjects, cart: nextCart, removedFurniture }
}
