import type { CartItem, OfficeObject, Product } from '~/types/office'
import type { ModuleProductSelection } from '~/types/moduleRecommendation'

/** 应用选品结果所需的最小 store 面（结构化类型，避免 util 反向依赖 store 实现）。 */
export interface ModuleProductSelectionStore {
  workspaceId?: string
  schemeToken?: string | null
  objects: OfficeObject[]
  canvasRevision: number
  savedCanvasRevision?: number
  products: Product[]
  cart: CartItem[]
  saveLocal: () => void
}

/** 选品发起时的楼层与方案版本；迟到响应不得写入其他楼层或其他版本。 */
export interface ModuleProductSelectionContext {
  floorId: string
  canvasRevision: number
  schemeToken: string | null
}

/**
 * 应用服务端模块选品结果（RENDER-004 抽取）：
 * 2D「款式推荐」与 3D「替换商品」共用同一份写回逻辑——画布对象、修订号、
 * 商品缓存与选品清单都来自服务端响应，前端不自行拼装商品事实。
 * 传入 expected 时，仅当 store 仍处于发起选品时的楼层与方案版本才写回。
 */
export function applyModuleProductSelection(
  store: ModuleProductSelectionStore,
  response: ModuleProductSelection,
  expected?: ModuleProductSelectionContext,
): boolean {
  if (expected && (store.workspaceId !== expected.floorId
    || store.canvasRevision !== expected.canvasRevision
    || store.schemeToken !== expected.schemeToken)) return false
  store.objects = response.canvas.objects
  store.canvasRevision = response.canvas.revision
  if (store.savedCanvasRevision !== undefined) store.savedCanvasRevision = response.canvas.revision
  const product = response.match.product
  store.products = [...store.products.filter(item => item.id !== product.id), product]
  for (const line of response.cartItems) {
    store.cart = [
      ...store.cart.filter(item => item.id !== line.lineId),
      { id: line.lineId, projectId: line.projectId, zoneId: line.zoneId, zoneName: line.zoneName, productId: line.productId, qty: line.qty } as CartItem,
    ]
  }
  store.saveLocal()
  return true
}
