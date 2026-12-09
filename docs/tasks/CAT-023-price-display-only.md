# CAT-023 商品价格仅显示金额

## 目标与范围

Office 前端所有商品价格展示统一只保留金额，不再显示「参考价」「销售价」「公共销售价」等价格前缀，多规格也不再拼「起」。

保留项：

- 收藏夹、本地详情页等位置的「本地商品」来源角标。
- 报价页和报价预览的「出厂价 / 成交单价 / 小计」列头与口径说明。
- 缺价时的「价格待补」「价格待定」「待报价」占位。

## 实现（纯前端，未改后端）

- `app/components/ProductCatalogCard.vue`：本地商品分支去掉「本地商品」和「参考价」，只渲染 `minReferencePrice` 金额；与公共商品分支样式一致。
- `app/components/ProductBundleItemPrice.vue`：去掉「本地商品 ·」和「参考价 / 销售价」，只渲染金额。
- `app/components/products/CatalogProductSpecifications.vue`：价格项不再显示可见标签，保留仅供读屏的「价格」；移除 `priceLabel` 属性。
- `app/pages/products/[rspuId].vue`：移除传入的 `price-label="公共销售价"`。
- `app/components/products/LocalProductWorkspace.vue`、`app/pages/products/admin.vue`：去掉「参考价」前缀，格式化函数不再传多规格标记。
- `app/utils/localReferencePrice.ts`：移除 `from` 参数，不再输出「起」。
- `scripts/e2e-workflows.mjs`、`scripts/e2e-product-scheme.mjs`：同步价格文案断言。

## 边界

- 后端未改。报价单 Excel 表头仍由 `ProjectQuotationWorkbookBuilder` 生成，导出文件不受本次改动影响。
- 收藏夹中的本地商品仍显示「价格待定」：收藏接口 `ProductListItemDto` 只返回 `retailPrice`，本地商品没有该字段；纯前端没有可用价格数据。

## 验证（2026-12-07）

- `pnpm build` 通过。
- `node scripts/e2e-product-scheme.mjs`、`node scripts/e2e-product-filters.mjs` 通过（3001 开发服务，本机 Edge 作为 Playwright 浏览器）。
- `node scripts/e2e-workflows.mjs` 通过（3002 生产构建）。开发服务上的首次运行被 Nuxt 开发错误浮标遮挡，与本次价格改动无关。
- 未执行真实后端价格、报价 Excel 导出和收藏夹本地商品价格验收。
