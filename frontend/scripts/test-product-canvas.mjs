import assert from 'node:assert/strict'
import {
  PRODUCT_CANVAS_BLOCKER_MESSAGES,
  PRODUCT_CANVAS_READ_ONLY_MESSAGE,
  isCanvasSyncUnsaved,
  productCanvasBlocker,
  productCanvasDisplayItems,
  productCanvasEntryBlocker,
  productCanvasReadOnly,
  productCanvasReturnRoute,
  productCanvasRouteQuery,
  productCanvasSummary,
  resolveProductCanvasScheme,
  resolveProductCanvasZoneId,
} from '../app/utils/productCanvas.ts'

const zone = { id: 'ROOM-1', reviewConfirmation: { status: 'CONFIRMED' } }
const furniture = [{ id: 'F1', layoutConfirmed: true }]

assert.equal(productCanvasEntryBlocker({ zone, furniture, unsaved: false }), null, '已保存且已复核、排版已确认时允许进入')
assert.equal(productCanvasEntryBlocker({ zone, furniture, unsaved: true })?.code, 'UNSAVED', '未保存优先阻断')
assert.equal(productCanvasEntryBlocker({ zone, furniture, unsaved: true })?.message, PRODUCT_CANVAS_BLOCKER_MESSAGES.UNSAVED)
assert.equal(productCanvasEntryBlocker({ zone: { reviewConfirmation: { status: 'STALE' } }, furniture })?.code, 'REVIEW_PENDING', '待复核阻断')
assert.equal(productCanvasEntryBlocker({ zone, furniture: [] })?.code, 'LAYOUT_PENDING', '没有家具视为待确认排版')
assert.equal(productCanvasEntryBlocker({ zone, furniture: [{ id: 'F1', layoutConfirmed: false }] })?.code, 'LAYOUT_PENDING', '存在未确认排版家具阻断')
assert.equal(productCanvasBlocker({ unsaved: true, reviewConfirmed: false, layoutConfirmed: false })?.code, 'UNSAVED', '多状态叠加按未保存、待复核、待排版顺序取首个原因')

assert.equal(isCanvasSyncUnsaved({ syncState: 'saved', canvasRevision: 3, savedCanvasRevision: 3 }), false)
assert.equal(isCanvasSyncUnsaved({ syncState: 'saving', canvasRevision: 3, savedCanvasRevision: 3 }), false, '仅模式同步中且修订一致不视为内容未保存')
assert.equal(isCanvasSyncUnsaved({ syncState: 'error', canvasRevision: 3, savedCanvasRevision: 3 }), true)
assert.equal(isCanvasSyncUnsaved({ syncState: 'idle', canvasRevision: 4, savedCanvasRevision: 3 }), true, '本地修订领先于已保存修订视为未保存')
assert.equal(isCanvasSyncUnsaved({ syncState: 'saved', canvasRevision: 3, savedCanvasRevision: 3 }), false)

assert.equal(productCanvasReadOnly({ authEnabled: true, auditView: true, role: 'DEALER', hasEditPermission: true }), true, '巡查只读优先')
assert.equal(productCanvasReadOnly({ authEnabled: true, role: 'DEALER', hasEditPermission: false }), false, '经销商账号可编辑')
assert.equal(productCanvasReadOnly({ authEnabled: true, role: 'USER', hasEditPermission: true }), false, '有 EDIT 权限成员可编辑')
assert.equal(productCanvasReadOnly({ authEnabled: true, role: 'USER', hasEditPermission: false }), true, '无 EDIT 权限成员只读')
assert.equal(productCanvasReadOnly({ authEnabled: false, role: 'USER', hasEditPermission: false }), false, '开发免登录模式非只读')

assert.deepEqual(productCanvasRouteQuery({ projectId: 'P1', floorId: 'F1', zoneId: 'Z1', slot: 'B' }), {
  projectId: 'P1', floorId: 'F1', zoneId: 'Z1', slot: 'B',
})
assert.deepEqual(productCanvasRouteQuery({ floorId: 'F1', zoneId: '', slot: 'X' }), { floorId: 'F1' }, '空值和非法方案槽不写入 URL')

const zones = [{ id: 'Z1' }, { id: 'Z2' }]
assert.equal(resolveProductCanvasZoneId(zones, 'Z2', 'Z1'), 'Z2', '优先请求中的可用房间')
assert.equal(resolveProductCanvasZoneId(zones, 'MISSING', 'Z2'), 'Z2', '请求房间不可用回退到当前房间')
assert.equal(resolveProductCanvasZoneId(zones, undefined, 'MISSING'), 'Z1', '无可用上下文时回退首个房间')
assert.equal(resolveProductCanvasZoneId([], 'Z1'), '', '没有房间返回空')

assert.deepEqual(resolveProductCanvasScheme({ activeSlot: 'B', confirmedSlot: 'B', slots: ['A', 'B'] }), {
  activeSlot: 'B', confirmedSlot: 'B', confirmed: true, slots: ['A', 'B'],
})
assert.deepEqual(resolveProductCanvasScheme({ activeSlot: 'A', alternativeSaved: true }), {
  activeSlot: 'A', confirmedSlot: null, confirmed: false, slots: ['A', 'B'],
}, '兼容旧版 alternativeSaved 推断已创建方案')
assert.deepEqual(resolveProductCanvasScheme(null), {
  activeSlot: 'A', confirmedSlot: null, confirmed: false, slots: ['A'],
})

assert.deepEqual(productCanvasReturnRoute('F1', 'Z1', true), {
  path: '/canvas', query: { mode: 'design', view: 'products', floorId: 'F1', zoneId: 'Z1' },
}, '可进入排版时返回对应房间的产品选型画布')
assert.deepEqual(productCanvasReturnRoute('F1', 'Z1', false), {
  path: '/canvas', query: { floorId: 'F1', zoneId: 'Z1' },
}, '不可进入排版时返回对应空间的总览定位')

const summary = productCanvasSummary([
  { productId: 'SKU1', productName: '办公桌', price: 1200 },
  { productId: 'SKU2', productName: '办公椅', price: 0.5 },
  { productId: '', productName: null, price: null },
])
assert.deepEqual(summary, { totalCount: 3, selectedCount: 2, pendingCount: 1, totalPrice: 1200.5 })

const display = productCanvasDisplayItems([{
  id: 'F1', kind: 'furniture', zoneId: 'Z1', label: '主管桌', x: 0, y: 0, w: 1500, h: 800, rotation: 0,
  layoutConfirmed: true, productId: 'SKU1',
  productSelection: { product: { id: 'SKU1', name: '胡桃木办公桌', variant: '1500×800', price: 1250 } },
}])
assert.deepEqual(display, [{
  id: 'F1', label: '主管桌', sizeText: '1500 × 800 mm', productId: 'SKU1',
  productName: '胡桃木办公桌', variantName: '1500×800', price: 1250, hasProduct: true, layoutConfirmed: true,
}], '产品画布条目展示真实家具与已选商品信息')
assert.equal(PRODUCT_CANVAS_READ_ONLY_MESSAGE.includes('只读'), true)

console.log('Product canvas context and gate tests passed')
