import type { RenderImageBox, RenderPreview } from '~/types/renderPreview'

export function snapshotProducts(job: RenderPreview) {
  const references = job.productReferences
  const hotspots = references?.productHotspots
  if (!references || !hotspots) return []
  return hotspots.items.map(item => {
    const reference = references.items.find(product => product.referenceId === item.productReferenceId && product.productId === item.productId)
    const selection = job.snapshot.furniture.find(furniture => furniture.id === item.furnitureId)?.productSelection?.product
    const product = selection?.id === item.productId ? selection : undefined
    const box = item.status === 'LOCATED' && item.source === 'VISION_VERIFIED' ? item.resultBbox1000 : undefined
    return {
      id: item.furnitureId, instance: item.furnitureReferenceId, code: item.productReferenceId, box,
      name: reference?.name || product?.name || '未记录商品名称',
      variant: reference?.variant || product?.variant || '未记录',
      imageUrl: reference?.imageUrl || product?.imageUrl,
      dimensions: [product?.widthMm, product?.depthMm, product?.heightMm]
        .map(size => size && size > 0 ? `${size} mm` : '未记录'),
      quantity: hotspots.items.filter(other => other.productReferenceId === item.productReferenceId).length,
      pending: item.status === 'PENDING',
    }
  })
}

export type SnapshotProduct = ReturnType<typeof snapshotProducts>[number]

function area(box: RenderImageBox) {
  return (box[2] - box[0]) * (box[3] - box[1])
}

export function locatedProducts(products: SnapshotProduct[]) {
  return products.filter((item): item is SnapshotProduct & { box: RenderImageBox } => !!item.box)
    .sort((first, second) => area(second.box) - area(first.box))
}

export function fitRenderImage(width: number, height: number, aspect: number) {
  const imageWidth = Math.min(width, height * aspect)
  const imageHeight = imageWidth / aspect
  return { width: imageWidth, height: imageHeight, left: (width - imageWidth) / 2, top: (height - imageHeight) / 2 }
}
