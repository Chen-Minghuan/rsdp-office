import type { CartItem, FurnitureObject, OfficeObject, ZoneObject } from '~/types/office'
import { prepareManualFurnitureCopies, rekeyManualFurnitureCopies } from '~/utils/manualFurnitureGroup'

export interface RoomLayoutClipboard {
  floorId: string
  sourceZoneId: string
  sourceOrigin: { x: number; y: number }
  items: FurnitureObject[]
  /** Selection facts captured with the furniture; later edits must not rewrite an existing preview. */
  cart: CartItem[]
}

export interface RoomLayoutPastePlan {
  objects: OfficeObject[]
  cart: CartItem[]
  copiedIds: string[]
  skippedSelectionCount: number
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function zoneOrigin(zone: ZoneObject) {
  const ring = zone.polygon || []
  if (ring.length) return {
    x: Math.min(...ring.map(point => point[0])),
    y: Math.min(...ring.map(point => point[1])),
  }
  return { x: zone.x, y: zone.y }
}

/** Capture the complete room, retaining manual-group relationships and selection snapshots. */
export function createRoomLayoutClipboard(floorId: string, zone: ZoneObject, sourceItems: FurnitureObject[], cart: CartItem[]): RoomLayoutClipboard | null {
  const items = sourceItems.filter(item => item.kind === 'furniture' && item.zoneId === zone.id)
  if (!items.length) return null
  const prepared = prepareManualFurnitureCopies(clone(items), items)
  return {
    floorId,
    sourceZoneId: zone.id,
    sourceOrigin: zoneOrigin(zone),
    items: clone(prepared),
    cart: clone(cart),
  }
}

/** Translate only to make the initial preview visible; final placement is entirely user-controlled. */
export function createRoomLayoutPreview(clipboard: RoomLayoutClipboard, target: ZoneObject, existingIds: Set<string>, idFactory: (prefix: string) => string): FurnitureObject[] {
  const origin = zoneOrigin(target)
  const dx = origin.x - clipboard.sourceOrigin.x
  const dy = origin.y - clipboard.sourceOrigin.y
  const used = new Set(existingIds)
  const uniqueId = (prefix: string) => {
    let id = idFactory(prefix)
    while (used.has(id)) id = idFactory(prefix)
    used.add(id)
    return id
  }
  const copies = clipboard.items.map(item => ({
    ...clone(item),
    x: item.x + dx,
    y: item.y + dy,
    zoneId: target.id,
    layoutGroupId: undefined,
    layoutClusterId: undefined,
    mixedBundleId: undefined,
    layoutReference: undefined,
    spaceTemplateId: target.spaceTemplateId,
    templateSpaceId: target.templateSpaceId || target.id,
    layoutConfirmed: false,
    locked: undefined,
  }))
  return rekeyManualFurnitureCopies(copies, uniqueId)
}

/**
 * Build one atomic canvas+cart paste. No placement hard validation belongs here:
 * the user explicitly confirms the preview coordinates, while layout confirmation remains pending.
 */
export function planRoomLayoutPaste(args: {
  clipboard: RoomLayoutClipboard
  previewItems: FurnitureObject[]
  target: ZoneObject
  objects: OfficeObject[]
  cart: CartItem[]
  canvasRevision: number
  idFactory: (prefix: string) => string
}): RoomLayoutPastePlan {
  const { clipboard, previewItems, target, canvasRevision } = args
  const objects = clone(args.objects)
  const cart = clone(args.cart)
  const existingIds = new Set(objects.map(item => item.id))
  const usedLineIds = new Set(cart.map(item => item.id))
  const sourceLines = new Map(clipboard.cart.map(item => [item.id, item]))
  const previewIds = new Set(previewItems.map(item => item.id))
  if (!previewItems.length || previewIds.size !== previewItems.length) throw new Error('粘贴预览为空或家具 ID 重复')
  if (previewItems.some(item => existingIds.has(item.id))) throw new Error('粘贴预览已变化，请重新粘贴')

  const copies = clone(previewItems)
  const targetLines = new Map<string, CartItem>()
  let skippedSelectionCount = 0
  for (const item of copies) {
    const sourceLineId = item.productSelection?.cartLineId
    const sourceLine = sourceLineId ? sourceLines.get(sourceLineId) : undefined
    const validSelection = !!item.productId && !!item.productSelection && !!sourceLine
      && sourceLine.zoneId === clipboard.sourceZoneId && sourceLine.productId === item.productId
    if (!validSelection) {
      if (item.productId || item.productSelection) skippedSelectionCount++
      item.productId = ''
      item.productSelection = undefined
    } else {
      let targetLine = targetLines.get(item.productId)
      if (!targetLine) {
        let id = args.idFactory('line')
        while (usedLineIds.has(id)) id = args.idFactory('line')
        usedLineIds.add(id)
        targetLine = { id, productId: item.productId, zoneId: target.id, zoneName: target.name, qty: 0 }
        targetLines.set(item.productId, targetLine)
      }
      targetLine.qty++
      item.productSelection = {
        ...item.productSelection!,
        cartLineId: targetLine.id,
        sourceCanvasRevision: canvasRevision,
      }
    }
    item.zoneId = target.id
    item.layoutConfirmed = false
  }

  for (const object of objects) {
    if (object.kind === 'furniture' && object.zoneId === target.id) object.layoutConfirmed = false
  }
  objects.push(...copies)
  cart.push(...targetLines.values())
  return { objects, cart, copiedIds: copies.map(item => item.id), skippedSelectionCount }
}
