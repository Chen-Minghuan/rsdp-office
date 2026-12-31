import type { ImportedProduct } from '~/types/imported-products'
import type { LocalProductCatalogItem } from '~/types/local-products'
import { localProductReference } from './catalogProductReference'

/**
 * 把本地商品目录行映射为共享目录的 ImportedProduct 形状。
 * categoryPath 由调用方决定：列表页展示中文标签，方案页只需要分类编码做筛选。
 */
export function localCatalogProduct(
  item: LocalProductCatalogItem,
  categoryPath: string[],
  imagePath: (imageId: string) => string,
): ImportedProduct {
  return {
    rspuId: localProductReference(item.id),
    rspuCode: item.factoryModel,
    externalCode: null,
    productName: item.name,
    productLevel: item.productLevel ?? null,
    categoryPath,
    primaryImageUrl: item.primaryImageId ? imagePath(item.primaryImageId) : null,
    retailPrice: null,
    minReferencePrice: item.minReferencePrice ?? null,
    multipleVariants: item.multipleVariants ?? false,
    status: 'active',
    createdAt: '',
    updatedAt: '',
  }
}
