import type { RenderImageBox, RenderPreview } from '~/types/renderPreview'

const reasons: Record<string, string> = {
  NOT_RETURNED: '模型未返回', DUPLICATE_F: '实例编号重复', INVALID_BOX: '矩形无效', CONFLICT: '重复框冲突',
  POSITION_MISMATCH: '与预计位置偏差较大', NO_PROJECTION: '无可见投影', IDENTITY_UNCERTAIN: '实例对应不确定',
  OCCLUDED: '完全遮挡', OUTSIDE: '画面外', MISSING: '未生成', UNCERTAIN: '可见范围不确定', NOT_VISIBLE: '不可见',
  UNVERIFIED: '未通过旧版核验', TIMEOUT: '商品定位超时', QUEUE_FULL: '定位队列已满', UNAVAILABLE: '定位服务暂时不可用', NO_BOXES: '没有可展示的框',
  TOKEN_LIMIT: '模型输出达到上限，定位结果不完整', EMPTY_RESPONSE: '识别模型未返回定位内容',
  INVALID_RESPONSE: '识别模型返回的数据格式异常', AUTH_FAILED: '商品定位模型鉴权失败',
  RATE_LIMITED: '商品定位请求受限，请稍后重试', REQUEST_REJECTED: '识别服务不支持当前请求参数或请求内容',
}

export const locationReason = (reason: string) => reasons[reason] ?? '未能确认位置'

export function snapshotProducts(job: RenderPreview, hotspots = job.productReferences?.productHotspots) {
  const references = job.productReferences
  if (!references || !hotspots) return []
  return hotspots.items.map(item => {
    const reference = references.items.find(product => product.referenceId === item.productReferenceId && product.productId === item.productId)
    const selection = job.snapshot.furniture.find(furniture => furniture.id === item.furnitureId)?.productSelection?.product
    const product = selection?.id === item.productId ? selection : undefined
    const observed = hotspots.version === 'product-hotspots-v1' ? item.source === 'VISION_VERIFIED' && item.status === 'LOCATED'
      : item.source === 'VISION_FULL' || item.source === 'VISION_REGION'
    const box = observed && (item.status === 'LOCATED' || item.status === 'CANDIDATE') ? item.resultBbox1000 : undefined
    const audit = job.qualityAudit?.items?.find(entry => entry.furnitureReferenceId === item.furnitureReferenceId)
    return {
      id: item.furnitureId, instance: item.furnitureReferenceId, code: item.productReferenceId, box,
      name: reference?.name || product?.name || '未记录商品名称',
      variant: reference?.variant || product?.variant || '未记录',
      imageUrl: reference?.imageUrl || product?.imageUrl,
      dimensions: [product?.widthMm, product?.depthMm, product?.heightMm]
        .map(size => size && size > 0 ? `${size} mm` : '未记录'),
      quantity: hotspots.items.filter(other => other.productReferenceId === item.productReferenceId).length,
      pending: item.status === 'PENDING',
      candidate: item.status === 'CANDIDATE',
      location: { PENDING: '定位中', LOCATED: '已定位', CANDIDATE: '待核对', UNLOCATED: '未定位' }[item.status],
      reason: item.reason ? locationReason(item.reason) : '',
      appearance: audit ? { PASS: '通过', FAIL: '未通过', UNCERTAIN: '待核对' }[audit.status] : job.auditPending ? '审核中' : '无审核结论',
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
