import type { CartItem, FurnitureObject, ZoneObject } from '~/types/office'

export interface FurnitureCopySelectionPlan {
  copies: FurnitureObject[]
  nextCart: CartItem[]
  toUpdate: Array<{ line: CartItem; qty: number }>
  toAdd: CartItem[]
  copiedSelectionCount: number
  skippedSelectionCount: number
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * Resolve product selection bindings for copied/pasted furniture inside a zone.
 * Validates each copied item's cart line binding against current or snapshot cart,
 * increments existing zone lines or creates new lines, and never mutates inputs.
 */
export function planFurnitureCopySelection(args: {
  copies: FurnitureObject[]
  zone: ZoneObject
  cart: CartItem[]
  sourceCart?: CartItem[]
  canvasRevision: number
  idFactory: (prefix: string) => string
}): FurnitureCopySelectionPlan {
  const { zone, canvasRevision, idFactory } = args
  const nextCart = clone(args.cart)
  const resolvedCopies = clone(args.copies)
  const currentLinesById = new Map(nextCart.map(row => [row.id, row]))
  const sourceLinesById = new Map((args.sourceCart ?? args.cart).map(row => [row.id, row]))
  const usedLineIds = new Set(nextCart.map(row => row.id))
  const updatedLineIds = new Set<string>()
  const addedLineIds = new Set<string>()
  let copiedSelectionCount = 0
  let skippedSelectionCount = 0

  for (const item of resolvedCopies) {
    if (!item.productId && !item.productSelection) {
      item.productId = ''
      item.productSelection = undefined
      continue
    }
    const sourceLineId = item.productSelection?.cartLineId
    const currentLine = sourceLineId ? currentLinesById.get(sourceLineId) : undefined
    const sourceLine = currentLine ?? (sourceLineId ? sourceLinesById.get(sourceLineId) : undefined)
    const validSelection = !!item.productId && !!item.productSelection && !!sourceLine
      && sourceLine.zoneId === zone.id && sourceLine.productId === item.productId
    if (!validSelection) {
      skippedSelectionCount++
      item.productId = ''
      item.productSelection = undefined
      continue
    }

    let targetLine: CartItem | undefined
    if (currentLine && currentLine.zoneId === zone.id && currentLine.productId === item.productId) {
      currentLine.qty += 1
      if (!addedLineIds.has(currentLine.id)) updatedLineIds.add(currentLine.id)
      targetLine = currentLine
    } else {
      const existing = nextCart.find(row => row.zoneId === zone.id && row.productId === item.productId)
      if (existing) {
        existing.qty += 1
        if (!addedLineIds.has(existing.id)) updatedLineIds.add(existing.id)
        targetLine = existing
      } else {
        let id = idFactory('line')
        while (usedLineIds.has(id)) id = idFactory('line')
        usedLineIds.add(id)
        targetLine = {
          id,
          productId: item.productId,
          zoneId: zone.id,
          zoneName: zone.name,
          qty: 1,
          ...(sourceLine.comboId ? { comboId: sourceLine.comboId } : {}),
        }
        nextCart.push(targetLine)
        currentLinesById.set(id, targetLine)
        addedLineIds.add(id)
      }
    }

    item.productSelection = {
      ...item.productSelection!,
      cartLineId: targetLine.id,
      sourceCanvasRevision: canvasRevision,
    }
    copiedSelectionCount++
  }

  const toUpdate = nextCart.filter(row => updatedLineIds.has(row.id)).map(line => ({ line, qty: line.qty }))
  const toAdd = nextCart.filter(row => addedLineIds.has(row.id))
  return {
    copies: resolvedCopies,
    nextCart,
    toUpdate,
    toAdd,
    copiedSelectionCount,
    skippedSelectionCount,
  }
}
