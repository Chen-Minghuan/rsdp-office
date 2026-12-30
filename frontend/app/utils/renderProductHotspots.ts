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
      id: item.furnitureId, productId: item.productId, instance: item.furnitureReferenceId, code: item.productReferenceId, box,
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
    .sort((first, second) => area(first.box) - area(second.box) || first.id.localeCompare(second.id))
}

type LocatedProduct = ReturnType<typeof locatedProducts>[number]
interface Marker {
  product: LocatedProduct
  left: number
  top: number
  radius: number
}

const directions = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const

export function layoutProductMarkers(products: LocatedProduct[], width: number, height: number) {
  const placed: Marker[] = []
  for (const product of products) {
    const [left, top, right, bottom] = product.box
    const centerX = (left + right) * width / 2000
    const centerY = (top + bottom) * height / 2000
    const halfWidth = (right - left) * width / 2000
    const halfHeight = (bottom - top) * height / 2000
    const radius = Math.min(7, halfWidth, halfHeight)
    const marker = { product, left: centerX, top: centerY, radius }
    const rangeX = Math.max(0, halfWidth - 8)
    const rangeY = Math.max(0, halfHeight - 8)
    let bestGap = -Infinity
    function tryPosition(horizontal: number, vertical: number) {
      const nextX = centerX + horizontal
      const nextY = centerY + vertical
      let gap = Infinity
      for (const other of placed) {
        gap = Math.min(gap, Math.hypot(nextX - other.left, nextY - other.top) - radius - other.radius)
      }
      if (gap > bestGap) {
        marker.left = nextX
        marker.top = nextY
        bestGap = gap
      }
      return gap >= 6
    }
    if (!tryPosition(0, 0) && radius === 7) {
      search: for (let distance = 4; distance < Math.hypot(rangeX, rangeY) + 4; distance += 4) {
        for (const [horizontal, vertical] of directions) {
          const step = horizontal && vertical ? distance / Math.SQRT2 : distance
          if (tryPosition(horizontal * Math.min(rangeX, step), vertical * Math.min(rangeY, step))) break search
        }
      }
    }
    placed.push(marker)
  }
  return placed
}

interface Bounds { left: number; top: number; width: number; height: number }

export function layoutPriceCards(markers: Marker[], viewport: Bounds) {
  const cards: Array<Marker & { card: Bounds }> = []
  const width = Math.min(136, viewport.width - 8), height = 44
  const minLeft = viewport.left + 4, minTop = viewport.top + 4
  const maxLeft = viewport.left + viewport.width - width - 4
  const maxTop = viewport.top + viewport.height - height - 4
  const occupied: Bounds[] = markers.map(({ left, top, radius }) => ({
    left: left - radius, top: top - radius, width: radius * 2, height: radius * 2,
  }))
  for (const marker of markers) {
    const { left, top, radius } = marker
    if (left + radius < viewport.left || left - radius > viewport.left + viewport.width
      || top + radius < viewport.top || top - radius > viewport.top + viewport.height) continue
    const gap = radius + 8
    const centerX = left - width / 2, centerY = top - height / 2
    const rightSide = left + gap, leftSide = left - gap - width
    let best = { left: centerX, top: centerY, width, height }
    let leastOverlap = Infinity
    function tryCard(horizontal: number, vertical: number) {
      const cardLeft = Math.max(minLeft, Math.min(horizontal, maxLeft))
      const cardTop = Math.max(minTop, Math.min(vertical, maxTop))
      let overlap = 0
      for (const other of occupied) {
        const dx = Math.min(cardLeft + width, other.left + other.width + 4) - Math.max(cardLeft, other.left - 4)
        const dy = Math.min(cardTop + height, other.top + other.height + 4) - Math.max(cardTop, other.top - 4)
        if (dx > 0 && dy > 0) overlap += dx * dy
        if (overlap >= leastOverlap) return false
      }
      leastOverlap = overlap
      best = { left: cardLeft, top: cardTop, width, height }
      return overlap === 0
    }
    const placed = (rightSide <= maxLeft && tryCard(rightSide, centerY)) || (leftSide >= minLeft && tryCard(leftSide, centerY))
      || tryCard(centerX, top - gap - height) || tryCard(centerX, top + gap)
    if (!placed) {
      for (let row = 1; row <= 2; row++) {
        const shift = row * (height + 4)
        if (tryCard(rightSide, centerY - shift) || tryCard(rightSide, centerY + shift)
          || tryCard(leftSide, centerY - shift) || tryCard(leftSide, centerY + shift)
          || tryCard(centerX, centerY - shift) || tryCard(centerX, centerY + shift)) break
      }
    }
    occupied.push(best)
    cards.push({ ...marker, card: { left: best.left - left, top: best.top - top, width, height } })
  }
  return cards.reverse()
}

export function fitRenderImage(width: number, height: number, aspect: number) {
  const imageWidth = Math.min(width, height * aspect)
  const imageHeight = imageWidth / aspect
  return { width: imageWidth, height: imageHeight, left: (width - imageWidth) / 2, top: (height - imageHeight) / 2 }
}
