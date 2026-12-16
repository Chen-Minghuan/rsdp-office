import type { CartItem, FurnitureObject, OfficeObject } from '~/types/office'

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

/** 删除空间及其选品时，按保留家具的实际房间拆分所有受影响的共享行。 */
export function planZoneDeletion(objects: OfficeObject[], cart: CartItem[], deletedIds: ReadonlySet<string>, newLineId: () => string) {
  const furnitureByLine = new Map<string, FurnitureObject[]>()
  const zones = new Map(objects.filter(object => object.kind === 'zone').map(zone => [zone.id, zone]))
  for (const object of objects) {
    if (object.kind !== 'furniture' || !object.productId || !object.productSelection?.cartLineId) continue
    const id = object.productSelection.cartLineId
    const items = furnitureByLine.get(id) ?? []
    items.push(object)
    furnitureByLine.set(id, items)
  }

  const affectedRows = new Set(cart.filter(line => (line.zoneId && deletedIds.has(line.zoneId))
    || furnitureByLine.get(line.id)?.some(item => item.productId === line.productId && deletedIds.has(item.zoneId))).map(line => line.id))

  function resolve(excluded: ReadonlySet<string>) {
    const bindings = new Map<string, string>()
    const nextCart = cart.flatMap(line => {
      if (!affectedRows.has(line.id)) return [line]
      const references = (furnitureByLine.get(line.id) || []).filter(item => item.productId === line.productId)
      const groups = new Map<string, FurnitureObject[]>()
      let removed = 0
      for (const item of references) {
        if (excluded.has(item.zoneId)) { removed++; continue }
        if (!zones.has(item.zoneId)) continue
        const items = groups.get(item.zoneId) ?? []
        items.push(item)
        groups.set(item.zoneId, items)
      }
      const ownerDeleted = !!line.zoneId && excluded.has(line.zoneId)
      const quantity = Math.max(0, line.qty - removed)
      if (!groups.size) return !ownerDeleted && quantity > 0 ? [{ ...line, qty: quantity }] : []
      const linkedCount = [...groups.values()].reduce((sum, items) => sum + items.length, 0)
      if (quantity < linkedCount) throw new Error('共享选品数量不足，请先核对项目清单')
      const keepId = line.zoneId && groups.has(line.zoneId) ? line.zoneId : groups.keys().next().value!
      const next = [...groups].map(([zoneId, items]) => {
        const id = zoneId === keepId ? line.id : newLineId()
        for (const item of items) bindings.set(item.id, id)
        return { ...line, id, zoneId, zoneName: zones.get(zoneId)!.name, qty: items.length }
      })
      const surplus = quantity - linkedCount
      if (!ownerDeleted && surplus) {
        const ownerRow = next.find(row => row.zoneId === line.zoneId)
        if (ownerRow) ownerRow.qty += surplus
        else next.push({ ...line, id: newLineId(), qty: surplus })
      }
      return next
    })
    const nextObjects = objects.filter(object => !excluded.has(object.kind === 'zone' ? object.id : object.zoneId || ''))
      .map(object => {
        if (object.kind !== 'furniture' || !object.productSelection) return object
        const lineId = bindings.get(object.id)
        return lineId && lineId !== object.productSelection.cartLineId
          ? { ...object, productSelection: { ...object.productSelection, cartLineId: lineId } }
          : object
      })
    return { objects: nextObjects, cart: nextCart }
  }

  return { next: resolve(deletedIds), undo: resolve(new Set()) }
}
