import type { FurnitureObject } from '~/types/office'

export interface FurnitureArrayOptions {
  columns: number
  rows: number
  gapXMm: number
  gapYMm: number
}

export interface FurnitureArrayPreviewItem extends FurnitureObject {
  sourceId: string
  cell: number
}

export interface FurnitureArraySourceUpdate {
  id: string
  patch: Partial<FurnitureObject>
}

export interface FurnitureArrayPlan {
  copies: FurnitureObject[]
  sourceUpdates: FurnitureArraySourceUpdate[]
}

export const FURNITURE_ARRAY_MAX_COPIES = 100
export const FURNITURE_ARRAY_MAX_AXIS = 20

/** 与 manualFurnitureGroup/placementDeskSupported 同一手动桌型集合；沿用主续标记的旧实例也纳入。 */
const MANUAL_DESK_TEMPLATE_IDS = new Set([
  'desk-straight', 'desk-l', 'desk-screen-l', 'desk-y', 'desk-four-hidden', 'desk-four-open', 'desk-pair', 'desk-l-pair',
])

function isManualDeskItem(item: FurnitureObject) {
  const templateId = item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || ''
  const baseId = templateId.endsWith('-desk-only') ? templateId.slice(0, -'-desk-only'.length) : templateId
  return MANUAL_DESK_TEMPLATE_IDS.has(baseId) || item.manualDeskRole != null
}

function footprint(item: FurnitureObject) {
  const radians = item.rotation * Math.PI / 180
  const w = Math.abs(item.w * Math.cos(radians)) + Math.abs(item.h * Math.sin(radians))
  const h = Math.abs(item.w * Math.sin(radians)) + Math.abs(item.h * Math.cos(radians))
  return { x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2, w, h }
}

function selectionBounds(items: FurnitureObject[]) {
  const boxes = items.map(footprint)
  return {
    minX: Math.min(...boxes.map(box => box.x)),
    minY: Math.min(...boxes.map(box => box.y)),
    maxX: Math.max(...boxes.map(box => box.x + box.w)),
    maxY: Math.max(...boxes.map(box => box.y + box.h)),
    width: Math.max(...boxes.map(box => box.x + box.w)) - Math.min(...boxes.map(box => box.x)),
    height: Math.max(...boxes.map(box => box.y + box.h)) - Math.min(...boxes.map(box => box.y)),
  }
}

export function furnitureArrayOptionsProblem(options: FurnitureArrayOptions): string | null {
  if (!options || typeof options !== 'object') return '阵列参数无效'
  const { columns, rows, gapXMm, gapYMm } = options
  if (!Number.isInteger(columns) || columns < 1 || columns > FURNITURE_ARRAY_MAX_AXIS) return `阵列列数需为 1–${FURNITURE_ARRAY_MAX_AXIS} 的整数`
  if (!Number.isInteger(rows) || rows < 1 || rows > FURNITURE_ARRAY_MAX_AXIS) return `阵列行数需为 1–${FURNITURE_ARRAY_MAX_AXIS} 的整数`
  if (!Number.isFinite(gapXMm) || gapXMm < 0) return '阵列横向间距不能为负数'
  if (!Number.isFinite(gapYMm) || gapYMm < 0) return '阵列纵向间距不能为负数'
  if ((columns * rows - 1) * 1 > FURNITURE_ARRAY_MAX_COPIES) return `阵列最多生成 ${FURNITURE_ARRAY_MAX_COPIES} 组副本`
  return null
}

interface ArrayCell {
  cell: number
  row: number
  col: number
  dx: number
  dy: number
}

function arrayCopiesFor(items: FurnitureObject[], options: FurnitureArrayOptions): ArrayCell[] {
  const { width, height } = selectionBounds(items)
  const cells: ArrayCell[] = []
  let nextCell = 1
  for (let row = 0; row < options.rows; row++) {
    for (let col = 0; col < options.columns; col++) {
      if (row === 0 && col === 0) continue
      cells.push({ cell: nextCell++, row, col, dx: col * (width + options.gapXMm), dy: row * (height + options.gapYMm) })
    }
  }
  return cells
}

/** 阵列预览（不落库）：以所选整体包围框为单元，横向/纵向按间距复制，含临时 ID 便于稳定渲染。 */
export function planFurnitureArrayPreview(items: FurnitureObject[], options: FurnitureArrayOptions): FurnitureArrayPreviewItem[] {
  if (!items.length || furnitureArrayOptionsProblem(options)) return []
  const copies: FurnitureArrayPreviewItem[] = []
  for (const cell of arrayCopiesFor(items, options)) {
    for (const item of items) {
      copies.push({
        ...JSON.parse(JSON.stringify(item)) as FurnitureObject,
        id: `array-preview:${item.id}:${cell.cell}`,
        sourceId: item.id,
        cell: cell.cell,
        x: item.x + cell.dx,
        y: item.y + cell.dy,
        productId: '',
        productSelection: undefined,
        layoutConfirmed: false,
      })
    }
  }
  return copies
}

/** 阵列提交：与预览使用同一包围框/偏移公式；每个阵列排单独成组，首件为主桌、同排其余为续桌。 */
export function planFurnitureArrayCopies(items: FurnitureObject[], options: FurnitureArrayOptions, idFactory: (source: FurnitureObject, cell: number) => string): FurnitureArrayPlan {
  if (!items.length || furnitureArrayOptionsProblem(options)) return { copies: [], sourceUpdates: [] }
  const copies: FurnitureObject[] = []
  const sourceUpdates: FurnitureArraySourceUpdate[] = []
  const cells = arrayCopiesFor(items, options)
  const deskSourceIndexes = items.map((item, index) => isManualDeskItem(item) ? index : -1).filter(index => index >= 0)
  const rowZeroAnchor = deskSourceIndexes.length
    ? items.find(item => item.manualDeskRole === 'main') || items[deskSourceIndexes[0]!]!
    : null
  const rowZeroGroupId = rowZeroAnchor
    ? rowZeroAnchor.manualGroupId || `array-mg:${rowZeroAnchor.id}:0`
    : null
  if (rowZeroAnchor && rowZeroGroupId && !rowZeroAnchor.manualGroupId) {
    sourceUpdates.push({
      id: rowZeroAnchor.id,
      patch: {
        manualGroupId: rowZeroGroupId,
        manualUnitId: rowZeroAnchor.manualUnitId || `array-mu:${rowZeroAnchor.id}`,
        manualUnitIndex: rowZeroAnchor.manualUnitIndex ?? 0,
        manualUnitKind: rowZeroAnchor.manualUnitKind || 'single',
        manualPartIndex: rowZeroAnchor.manualPartIndex ?? 0,
        manualDeskRole: 'main',
        manualParentId: rowZeroAnchor.manualParentId,
        manualParentAnchorId: rowZeroAnchor.manualParentAnchorId,
      },
    })
  }
  const rows = new Map<number, Array<{ copy: FurnitureObject; source: FurnitureObject }>>()
  for (const cell of cells) {
    for (const item of items) {
      const copy = JSON.parse(JSON.stringify(item)) as FurnitureObject
      copy.id = idFactory(item, cell.cell)
      copy.x = item.x + cell.dx
      copy.y = item.y + cell.dy
      copy.productId = ''
      copy.productSelection = undefined
      copy.layoutGroupId = undefined
      copy.layoutClusterId = undefined
      copy.mixedBundleId = undefined
      copy.layoutReference = undefined
      copy.manualGroupId = undefined
      copy.manualUnitId = undefined
      copy.manualParentId = undefined
      copy.manualParentAnchorId = undefined
      copy.manualUnitKind = undefined
      copy.manualPartIndex = undefined
      copy.manualDeskRole = undefined
      copy.manualChainOrder = undefined
      copy.manualFlowAngle = undefined
      copy.manualFlowStepMm = undefined
      copy.layoutConfirmed = false
      copies.push(copy)
      if (isManualDeskItem(item)) {
        const row = rows.get(cell.row) || []
        row.push({ copy, source: item })
        rows.set(cell.row, row)
      }
    }
  }
  for (const [rowIndex, rowItems] of rows) {
    if (rowIndex === 0) {
      if (!rowZeroGroupId || !rowZeroAnchor) continue
      const baseUnitIndex = Math.max(-1, ...items
        .filter(item => isManualDeskItem(item) && item.manualGroupId === rowZeroGroupId)
        .map(item => item.manualUnitIndex ?? -1)) + 1
      let parentId = rowZeroAnchor.id
      let unitIndex = baseUnitIndex
      for (const { copy } of rowItems) {
        copy.manualGroupId = rowZeroGroupId
        copy.manualUnitId = `array-mu:${copy.id}`
        copy.manualUnitIndex = unitIndex++
        copy.manualUnitKind = 'single'
        copy.manualPartIndex = 0
        copy.manualParentId = parentId
        copy.manualParentAnchorId = 'row-right'
        copy.manualDeskRole = 'continuation'
        parentId = copy.id
      }
      continue
    }
    const rowGroupId = `array-mg:${rowItems[0]!.copy.id}:${rowIndex}`
    rowItems.forEach(({ copy }, index) => {
      copy.manualGroupId = rowGroupId
      copy.manualUnitId = `array-mu:${copy.id}`
      copy.manualUnitIndex = index
      copy.manualUnitKind = 'single'
      copy.manualPartIndex = 0
      copy.manualDeskRole = index === 0 ? 'main' : 'continuation'
      copy.manualParentId = index === 0 ? undefined : rowItems[index - 1]!.copy.id
      copy.manualParentAnchorId = index === 0 ? undefined : 'row-right'
    })
  }
  return { copies, sourceUpdates }
}
