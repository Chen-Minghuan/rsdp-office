import type { ImportedProduct } from '~/types/imported-products'
import type { ModuleProductCandidate, ModuleRecommendation } from '~/types/moduleRecommendation'

/** 选品上下文里的一张商品卡：按 RSPU 聚合框式推荐返回的规格级候选。 */
export interface CatalogSelectionProduct {
  rspuId: string
  product: ImportedProduct
  candidates: ModuleProductCandidate[]
  best: ModuleProductCandidate
  bestScore: number | null
}

/** 把框式推荐的规格级候选按 RSPU 聚合为商品卡，顺序沿用后端适配度排序。 */
export function groupSelectionCandidates(result: ModuleRecommendation | null): CatalogSelectionProduct[] {
  if (!result) return []
  const byRspu = new Map<string, CatalogSelectionProduct>()
  for (const candidate of result.candidates) {
    const rspuId = candidate.product.rspuId
    if (!rspuId) continue
    const score = candidate.relevanceScore ?? null
    let entry = byRspu.get(rspuId)
    if (!entry) {
      entry = {
        rspuId,
        product: candidateToImportedProduct(candidate, rspuId),
        candidates: [],
        best: candidate,
        bestScore: score,
      }
      byRspu.set(rspuId, entry)
    }
    entry.candidates.push(candidate)
    const currentBest = entry.bestScore
    if (score != null && (currentBest == null || score > currentBest)) {
      entry.best = candidate
      entry.bestScore = score
      // 卡片展示跟随最高适配度规格的价格与主图。
      entry.product = candidateToImportedProduct(candidate, rspuId)
    }
  }
  return [...byRspu.values()]
}

function candidateToImportedProduct(candidate: ModuleProductCandidate, rspuId: string): ImportedProduct {
  const product = candidate.product
  return {
    rspuId,
    rspuCode: null,
    externalCode: null,
    productName: product.name || '未命名商品',
    productLevel: product.productLevel ?? null,
    categoryPath: null,
    colorPrimaryName: product.colorPrimaryName || null,
    primaryImageUrl: product.imageUrl || null,
    retailPrice: product.price > 0 ? product.price : null,
    minReferencePrice: product.price > 0 ? product.price : null,
    multipleVariants: false,
    status: 'active',
  }
}

export function formatScore(value: number | null): string {
  if (value == null || Number.isNaN(value)) return '—'
  return Number(value.toFixed(2)).toLocaleString()
}
