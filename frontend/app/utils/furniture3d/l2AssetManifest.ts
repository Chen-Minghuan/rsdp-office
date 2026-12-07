import { hasProductModel, registerProductModel } from './modelRegistry'

export interface L2ManifestItem {
  productId?: string
  key?: string
  url?: string
  unit?: 'mm' | 'm'
  nativeSizeMm?: { widthMm: number; depthMm: number; heightMm: number }
  frameKey?: string
  materialKey?: string
  status?: string
  visualReviewStatus?: 'unreviewed' | 'approved'
  visualReviewedBy?: string
  visualReviewedAt?: string
  qc?: { silhouetteIou?: number; silhouetteIouTop?: number; footprintErrorMm?: number; checkedAt?: string }
}

export function registerL2Asset(item: L2ManifestItem): boolean {
  if (!item.productId || !item.key || !item.url || !item.nativeSizeMm || !['approved', 'pipeline_valid'].includes(item.status || '')) return false
  registerProductModel(item.productId, {
    key: item.key,
    url: item.url,
    unit: item.unit || 'mm',
    nativeSizeMm: item.nativeSizeMm,
    anchor: 'floor-center',
    frameKey: item.frameKey,
    materialKey: item.materialKey,
    status: item.status as 'approved' | 'pipeline_valid',
    visualReviewStatus: item.visualReviewStatus || 'unreviewed',
    visualReviewedBy: item.visualReviewedBy,
    visualReviewedAt: item.visualReviewedAt,
    qc: item.qc ? {
      silhouetteIou: item.qc.silhouetteIou ?? item.qc.silhouetteIouTop,
      footprintErrorMm: item.qc.footprintErrorMm,
      checkedAt: item.qc.checkedAt,
    } : undefined,
  })
  return true
}

export const hasRegisteredL2Asset = hasProductModel
