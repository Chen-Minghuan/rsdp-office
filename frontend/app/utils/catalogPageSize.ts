export const CATALOG_PAGE_SIZE_OPTIONS = [100, 150, 200] as const
export const CATALOG_PAGE_SIZE_CUSTOM = 'custom'
export const CATALOG_DEFAULT_PAGE_SIZE = 100
export const CATALOG_PAGE_SIZE_MIN = 1
export const CATALOG_PAGE_SIZE_MAX = 500

/** 每页数量归一化：非数字、非正整数或超出 1–500 一律回退默认值 100。 */
export function normalizeCatalogPageSize(value: unknown): number {
  const size = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  if (!Number.isFinite(size)) return CATALOG_DEFAULT_PAGE_SIZE
  const rounded = Math.floor(size)
  if (rounded < CATALOG_PAGE_SIZE_MIN || rounded > CATALOG_PAGE_SIZE_MAX) return CATALOG_DEFAULT_PAGE_SIZE
  return rounded
}
