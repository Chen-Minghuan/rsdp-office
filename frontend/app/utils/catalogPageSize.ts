export const CATALOG_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const
export const CATALOG_AUTO_PAGE_SIZE = 'auto'
export const CATALOG_PAGE_SIZE_MAX = 100

export function computeCatalogAutoPageSize(input: {
  columns: number
  cardHeight: number
  rowGap: number
  availableHeight: number
  maximum?: number
}) {
  const columns = Math.max(1, Math.floor(input.columns || 0))
  const rowGap = Math.max(0, input.rowGap || 0)
  const cardHeight = Math.max(1, input.cardHeight || 0)
  const availableHeight = Math.max(0, input.availableHeight || 0)
  const rows = Math.max(1, Math.ceil(availableHeight / (cardHeight + rowGap)))
  return Math.min(input.maximum ?? CATALOG_PAGE_SIZE_MAX, columns * rows)
}

export function catalogPageSizeSelectValue(auto: boolean, pageSize: number) {
  return auto ? CATALOG_AUTO_PAGE_SIZE : String(pageSize)
}
