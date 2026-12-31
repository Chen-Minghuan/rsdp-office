export type ProductGrade = 'S' | 'A' | 'B'

export const PRODUCT_GRADE_ORDER: readonly ProductGrade[] = ['S', 'A', 'B']

/**
 * 解析一个或多个商品等级来源（如 "A,B"、"S A"、"A级" 或变体等级列表），
 * 去重并按 S / A / B 固定顺序返回。
 */
export function parseProductLevels(...sources: Array<string | null | undefined>): ProductGrade[] {
  const found = new Set<ProductGrade>()
  for (const source of sources) {
    if (!source) continue
    for (const raw of source.split(/[,\s/、]+/)) {
      const token = raw.trim().toUpperCase().replace(/级$/, '')
      if (token === 'S' || token === 'A' || token === 'B') {
        found.add(token)
      }
    }
  }
  return PRODUCT_GRADE_ORDER.filter(grade => found.has(grade))
}

/** 将商品等级格式化为空格分隔文本（如 "A B"、"S A"、"A"）。 */
export function formatProductLevels(...sources: Array<string | null | undefined>): string {
  return parseProductLevels(...sources).join(' ')
}

/** 将选中的商品等级序列化为规范的逗号分隔字符串（如 "A,B"、"S,A"）。 */
export function serializeProductLevels(levels: readonly ProductGrade[]): string {
  const set = new Set(levels)
  return PRODUCT_GRADE_ORDER.filter(grade => set.has(grade)).join(',')
}
