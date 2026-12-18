import type { FurnitureObject, Product } from '~/types/office'
import { localProductId } from '~/utils/catalogProductReference'
import { furnitureById, manualFurnitureDisplayName } from '~/utils/manualFurniture'

/** 底部选品栏的一个槽位：同一模块（同名称、尺寸、模板）的所有家具共用一个槽位。 */
export interface CatalogSelectionSlot {
  key: string
  label: string
  category: string
  widthMm: number
  depthMm: number
  heightMm: number | null
  glyphTemplateId: string
  /** 槽位顺序（1 起），与画布「组号-子序号」角标的组号一致。 */
  groupIndex: number
  items: FurnitureObject[]
  selectedItems: FurnitureObject[]
  unselectedItems: FurnitureObject[]
  /** 逐件家具的已选商品，供多子项弹层展示；槽位汇总取 product。 */
  itemProducts: (Product | null)[]
  product: Product | null
}

export interface CatalogSelectionQueryOptions {
  floorId?: string | null
  zoneId: string
  /** 显式指定目标家具（如整组替换）；缺省按 slotDefaultTargetIds 的补选口径。 */
  targetIds?: string[]
}

export interface CatalogCategoryOption {
  value: string
  label: string
}

/** 已支持跨目录按名称及品类别名查找的布局桌型。 */
export function catalogSelectionKeyword(category: string) {
  return ['职员桌', '高管桌', '主管桌', '总裁桌'].includes(category) ? category : ''
}

const CATALOG_CATEGORY_ALIASES: Record<string, string[]> = {
  '前台': ['前台', '接待台', '迎宾台'],
  '座椅': ['座椅', '椅子', '办公椅', '办公转椅', '职员椅', '电脑椅', '转椅', '总裁椅', '高管椅', '主管椅', '经理椅', '老板椅', '班椅', '会议椅', '洽谈椅', '访客椅', '接待椅', '宾客椅', '休闲椅', '休闲单椅', '扶手椅', '单椅', '吧椅', '吧凳', '高脚椅', '餐椅'],
  '会议与洽谈': ['会议桌', '会议台', '洽谈桌', '谈判桌', '会议', '洽谈', '桌子', '桌类'],
  '收纳': ['收纳柜', '文件柜', '柜子', '储物柜', '茶水柜', '矮柜', '高柜', '边柜', '斗柜', '书柜', '活动柜', '底抽柜', '移动柜', '三抽柜', '推柜'],
  '接待休闲': ['沙发', '茶几', '咖啡几', '咖啡桌', '边几', '角几', '侧几', '边桌', '圆几', '方几', '休闲椅', '接待'],
  '设备辅助': ['白板', '绿植', '盆栽', '设备'],
}

function categorySegments(label: string) {
  return label.split('/').map(part => part.trim()).filter(Boolean)
}

/** 在商品库分类选项中找与家具分类最接近的一个；无匹配时返回 null。 */
export function matchCatalogCategoryOption(requested: string, options: CatalogCategoryOption[]) {
  const keyword = requested.trim()
  if (!keyword) return null
  const aliases = [...new Set([keyword, ...(CATALOG_CATEGORY_ALIASES[keyword] ?? [])])]
  let best: { option: CatalogCategoryOption; score: number; depth: number } | null = null
  for (const option of options) {
    const segments = categorySegments(option.label)
    let score = 0
    if (option.value === keyword || option.label === keyword) score = 100
    else if (option.value.endsWith(':' + keyword)) score = 96
    else if (segments.some(segment => aliases.includes(segment))) score = 80
    else if (segments.some(segment => aliases.some(alias => segment.includes(alias) || alias.includes(segment)))) score = 60
    if (!score) continue
    if (!best || score > best.score
      || (score === best.score && segments.length < best.depth)
      || (score === best.score && segments.length === best.depth && option.label.length < best.option.label.length)) {
      best = { option, score, depth: segments.length }
    }
  }
  return best?.option ?? null
}

/** L 桌不分弧形/圆角，选品与批量替换统一按同一类桌面模块处理。 */
export function catalogSelectionTemplateId(templateId: string | undefined) {
  const id = templateId || ''
  const deskOnly = id.endsWith('-desk-only')
  const base = deskOnly ? id.slice(0, -'-desk-only'.length) : id
  const normalized = ['desk-screen-l', 'desk-l-rounded'].includes(base) ? 'desk-l' : base
  return deskOnly ? normalized + '-desk-only' : normalized
}

export function catalogSelectionGroupKey(item: FurnitureObject) {
  return [
    manualFurnitureDisplayName(item.label, catalogSelectionCategory(item)),
    item.w,
    item.h,
    catalogSelectionTemplateId(item.furnitureTemplateId),
    item.heightMm ?? '',
    JSON.stringify(item.moduleSnapshot || null),
  ].join('\u0000')
}

export function catalogSelectionCategory(item: FurnitureObject) {
  return item.moduleSnapshot?.category
    || furnitureById.get(item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || '')?.category
    || ''
}

/** 单件家具是否已选品：与服务端「待选品」口径一致（productId 非空或已有选品快照）。 */
export function hasSelectedProduct(item: FurnitureObject) {
  return !!item.productSelection?.product || !!item.productId
}

/** 选品快照只补商品资料，过往单价不能当作当前报价。 */
export function selectedProduct(items: FurnitureObject[], products: Product[]) {
  for (const item of items) {
    const cached = item.productId ? products.find(product => product.id === item.productId) : null
    if (cached) return cached
    const snapshot = item.productSelection?.product
    if (snapshot) return { ...snapshot, price: 0 }
  }
  return null
}

/** 旧公共选品原图失效时，仅给出可明确标注的本地参考图，不替换商品、规格或价格。 */
export function catalogSelectionReferenceImage(product: Product, products: Product[]) {
  if (!product.rspuId || localProductId(product.rspuId)) return
  const name = product.name?.trim()
  const color = product.colorPrimaryName?.trim()
  if (!name || !color || ![product.widthMm, product.depthMm, product.heightMm].every(mm => mm != null && mm > 0)) return
  const matches = products.filter(candidate => localProductId(candidate.rspuId || '')
    && candidate.name?.trim() === name && candidate.colorPrimaryName?.trim() === color
    && candidate.widthMm === product.widthMm && candidate.depthMm === product.depthMm && candidate.heightMm === product.heightMm)
  return matches.length === 1 ? matches[0]?.imageUrl : undefined
}

export function catalogSelectionSlots(items: FurnitureObject[], products: Product[] = []): CatalogSelectionSlot[] {
  const result: CatalogSelectionSlot[] = []
  for (const item of items) {
    const key = catalogSelectionGroupKey(item)
    const existing = result.find(slot => slot.key === key)
    if (existing) existing.items.push(item)
    else result.push({
      key,
      label: manualFurnitureDisplayName(item.label || '未命名家具', catalogSelectionCategory(item)),
      category: catalogSelectionCategory(item),
      widthMm: item.w,
      depthMm: item.h,
      heightMm: item.heightMm ?? null,
      glyphTemplateId: item.moduleSnapshot?.glyphTemplateId || item.furnitureTemplateId || 'desk-straight',
      groupIndex: 0,
      items: [item],
      selectedItems: [],
      unselectedItems: [],
      itemProducts: [],
      product: null,
    })
  }
  return result.map((slot, index) => {
    const itemProducts = slot.items.map(item => selectedProduct([item], products))
    return {
      ...slot,
      groupIndex: index + 1,
      selectedItems: slot.items.filter(hasSelectedProduct),
      unselectedItems: slot.items.filter(item => !hasSelectedProduct(item)),
      itemProducts,
      product: selectedProduct(slot.items, products),
    }
  })
}

/**
 * 默认选品目标：部分已选时只取未选子集（补选不覆盖已选）；
 * 全未选=整组补选，全已选=整组（进入详情后可选择仅换单件或整组替换）。
 */
export function slotDefaultTargetIds(slot: CatalogSelectionSlot) {
  return slot.selectedItems.length && slot.unselectedItems.length
    ? slot.unselectedItems.map(item => item.id)
    : slot.items.map(item => item.id)
}

/** 去选品/切换槽位共用的地址参数。品类信息不再通过 URL 传递，改由框式推荐在服务端按家具 ID 推导。 */
export function catalogSelectionQuery(slot: CatalogSelectionSlot, options: CatalogSelectionQueryOptions) {
  const query: Record<string, string> = {
    selectFor: '1',
    zoneId: options.zoneId,
    targetIds: (options.targetIds?.length ? options.targetIds : slotDefaultTargetIds(slot)).join(','),
  }
  if (options.floorId) query.floorId = options.floorId
  const keyword = catalogSelectionKeyword(slot.category)
  if (keyword) query.search = keyword
  return query
}

export interface CatalogGoToTarget {
  slot: CatalogSelectionSlot
  targetIds: string[]
}

/**
 * 「去选品」目标：当前选中的家具都属于同一槽位时进入该槽位
 * （整组选中按默认补选口径，组内单件/子集只带选中的家具）；
 * 未选中或跨槽位选择时回退到第一个仍有未选家具的槽位。
 */
export function resolveGoToCatalogTarget(slots: CatalogSelectionSlot[], selectedIds: readonly string[]): CatalogGoToTarget | null {
  if (!slots.length) return null
  const uniqueSelectedIds = [...new Set(selectedIds.filter(Boolean))]
  if (uniqueSelectedIds.length) {
    const selectedSet = new Set(uniqueSelectedIds)
    const matchedSlots = slots.filter(slot => slot.items.some(item => selectedSet.has(item.id)))
    if (matchedSlots.length === 1) {
      const slot = matchedSlots[0]!
      const slotItemIds = new Set(slot.items.map(item => item.id))
      if (uniqueSelectedIds.every(id => slotItemIds.has(id))) {
        const selectedInSlot = slot.items.filter(item => selectedSet.has(item.id)).map(item => item.id)
        return {
          slot,
          targetIds: selectedInSlot.length === slot.items.length ? slotDefaultTargetIds(slot) : selectedInSlot,
        }
      }
    }
  }
  const fallback = slots.find(slot => slot.unselectedItems.length > 0) || slots[0]
  return fallback ? { slot: fallback, targetIds: slotDefaultTargetIds(fallback) } : null
}

export function slotTargetIds(slot: CatalogSelectionSlot) {
  return slot.items.map(item => item.id)
}

/** 组号-子序号角标（1-1、1-2），画布覆盖层与详情页子项选择共用。 */
export function slotItemBadge(slot: CatalogSelectionSlot, itemId: string) {
  const index = slot.items.findIndex(item => item.id === itemId)
  return index < 0 ? '' : `${slot.groupIndex}-${index + 1}`
}

/** URL 目标定位槽位：targetIds 是该槽位家具的非空子集即匹配（补选子集、单件都能定位到本组）。 */
export function sameSlotTargets(slot: CatalogSelectionSlot, targetIds: string[]) {
  if (!targetIds.length) return false
  const ids = new Set(slotTargetIds(slot))
  return targetIds.every(id => ids.has(id))
}
