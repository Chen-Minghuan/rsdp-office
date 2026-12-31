# 商品卡片等级显示链路与边界

更新日期：2026-12-31。本文基于当前工作区源码逐段核对（未运行构建、接口或数据库验证）。核对文件包括 `RsdpCatalogGateway.java`、`ProductListItemDto.java`、`ProductDetailDto.java`、`ProductCatalogBrowseService.java`、`ProductCatalogBrowseController.java`、`types/imported-products.ts`、`types/local-products.ts`、`utils/localCatalogProduct.ts`、`utils/catalogRecommendationSelection.ts`、`ProductCatalogCard.vue`、`ProductCatalogTile.vue` 与 `pages/products/index.vue`。

## 1. 商品库列表卡片的完整链路

```text
主库商品 rspu.productLevel（业务等级 S/A/B/C）
  → Office RsdpClient 拉取主库列表 JSON 行 row["productLevel"]
  → RsdpCatalogGateway.toListItem(row)：dto.setProductLevel(textOrNull(row, "productLevel"))
  → ProductListItemDto.productLevel（Java String，JSON 字段名 productLevel）
  → ProductCatalogBrowseService.Row.shared（本地行 local 非空且 shared=null；公共行反之）
  → GET /api/v1/products/browse 响应 data.rows[].shared.productLevel
  → 前端 useOfficeApi.browseProductCatalog() 返回 CatalogBrowsePage（rows: CatalogBrowseRow[]）
  → pages/products/index.vue 的 pageProducts 直接取 row.shared（结构类型即 ImportedProduct）
  → ImportedProduct.productLevel?: string | null（types/imported-products.ts）
  → ProductCatalogCard.vue：:level="product.productLevel"
  → ProductCatalogTile.vue：levelChips computed → 商品名与 #metadata 插槽之间的灰色字母 chip
```

各环节核对细节：

1. **上游主库来源**：主库商品字段为 `rspu.productLevel`（等级口径 `S/A/B/C`，Office 筛选请求 `CatalogProductPageRequest.LEVELS` 白名单也是 `Set.of("S", "A", "B", "C")`）。Office 后端不直连主库 `rspu` 表，而是通过 `RsdpClient` 读取上游主库 HTTP JSON 行。
2. **`RsdpCatalogGateway.toListItem()`**：方法内执行 `dto.setProductLevel(textOrNull(row, "productLevel"))`。`textOrNull` 只把 JSON `null`/缺字段转成 Java `null`，不会改写其他字符串，也不校验是否属于 `S/A/B/C`。列表的 `toListItem` 有多条上游入口，但都汇聚到该方法：
   - `pageProducts(...)` → `loadProductPage(...)` 请求上游 `GET /api/v1/products/catalog-page?...`（browse 无颜色/分类/高级筛选/别名等条件时的快速窗口分支 `sharedWindow` 走这里）；
   - `listSharedCatalogForBrowse()` / `listFilterProducts(...)` 的摘要列表 → `readProducts("full", ...)` → `readLegacyProducts(...)` 分页拉取上游 `GET /api/v1/products?...&viewMode=full`（browse 的 `sharedProducts()` 快照、facets 及带部分筛选的分支走这里）；
   - 高级筛选分支 `filteredSharedWindow` 使用 `listFilterProducts` 返回的 `CatalogFilterProduct.summary()`；`loadFilterSnapshot` 只是另调 `getProductDetail` 取 `description` 和 `variants` 包在 summary 外，不会覆盖 summary 已有的 `productLevel`。
3. **`ProductListItemDto`**（`dto/response/ProductListItemDto.java`）：字段为 `private String productLevel`，由 Lombok `@Data` 生成 getter/setter，Jackson 序列化为 `productLevel`。
4. **`GET /api/v1/products/browse`**：
   - `ProductCatalogBrowseController.page(...)` 返回 `Result<ProductCatalogBrowseService.Page>`；
   - `ProductCatalogBrowseService.Row` 定义为 `record Row(CatalogItem local, ProductListItemDto shared)`；`merge(...)` 保证本地商品行是 `new Row(local, null)`、公共商品行是 `new Row(null, shared)`；
   - 因此前端拿到的公共行字段路径是 `data.rows[i].shared.productLevel`（统一响应包装 `Result` 的 `data` 内）。
5. **前端类型与列表取值**：
   - `useOfficeApi.ts` 的 `browseProductCatalog` 请求 `GET /api/v1/products/browse?...` 并返回 `CatalogBrowsePage`；
   - `types/imported-products.ts` 中 `CatalogBrowseRow = { local: LocalProductCatalogItem, shared: null } | { local: null, shared: ImportedProduct }`，`ImportedProduct.productLevel?: string | null`；
   - `pages/products/index.vue` 的 `pageProducts` 对非本地行直接返回 `row.shared`，没有再做字段逐个拷贝，因此后端 JSON 的 `shared.productLevel` 原样成为 `ImportedProduct.productLevel`。
6. **Card → Tile 渲染**：
   - `ProductCatalogCard.vue` 向 `ProductCatalogTile` 传 `:level="product.productLevel"`；
   - `ProductCatalogTile.vue` 接收 `level?: string | null`，`levelChips` 为：
     `const level = props.level?.trim(); return level ? [level] : []`；
   - 模板在名称 `<span>` 与 `<slot name="metadata" />` 之间渲染 `<div v-if="levelChips.length" class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-4 text-neutral-500">`，内部 `<span :title="`${chip}级`">{{ chip }}</span>`；
   - 例如 `productLevel = "S"` 时显示单个字母 `S`，`title` 为 `S级`；`10.5px` 中性灰文字、无紫色填充。`level` 为 `null`、`undefined`、空串或纯空白时 `levelChips` 为空，整个外层容器不渲染，不会因父容器 `gap-1` 留出空白行。

## 2. SPU 单值与规格级多档等级的边界

- 详情接口另有完整的等级结构：`RsdpCatalogGateway.getProductDetail(rspuId)` 返回 `ProductDetailDto`：
  - `ProductDetailDto.productLevel` 取自上游详情 `rspu.productLevel`（`dto.setProductLevel(textOrNull(rspu, "productLevel"))`）；
  - `ProductDetailDto.Variant.productLevel`（前端 `ProductVariant.productLevel`）取自 `/api/v1/products/{rspuId}/variants` 每个规格 `v.productLevel`。
- **列表卡片只用 SPU 单值**：`ProductListItemDto` 没有 `variants` 字段，`browse` 列表行也不会为每个商品附带规格等级数组。`ProductCatalogCard` / `Tile` 不请求详情或规格接口，也不按规格做去重/聚合，列表页不会发起额外规格请求。
- **等级值与显示格式边界**：前端 `Tile` 只做 `trim` 并把整个字符串放进单元素数组 `[level]`，既不校验 `S/A/B/C`，也不把 `"S A B"` 或 `"S,A"` 拆成多个 chip；若上游返回值异常或带分隔符，会原样作为一个字符串显示。
- **若要显示「S A B」多档，属于另立项工作**：需要后端在列表快照/DTO 中按规格聚合 distinct 非空等级（明确是否只统计 active 规格、固定排序 `S → A → B → C` 及空值回退规则），扩展 `ProductListItemDto`（及 browse / 列表 / 筛选快照链路）和前端 `ImportedProduct`、Card/Tile 的多值契约（如 `levels?: string[]`），不能用现有单值 `level` 直接冒充多档聚合。

## 3. 本地商品为什么不显示也不占位

- 后端本地目录行 `LocalProductModels.CatalogItem` 与前端 `LocalProductCatalogItem`（`types/local-products.ts` 43–47 行）都**没有** `productLevel` 字段。
- `utils/localCatalogProduct.ts` 的 `localCatalogProduct(item, categoryPath, imagePath)` 把本地商品转换成 `ImportedProduct` 形状时，返回对象字面量中**不包含 `productLevel` 键**，所以转换后的 `product.productLevel` 为 `undefined`。
- `ProductCatalogCard` 传给 `Tile` 的 `level` 因而是 `undefined`，`levelChips` 为空，`v-if` 整块跳过；卡片只用 `localProductId(product.rspuId)` 判断显示本地参考价，不伪造公共等级。

## 4. 复用视图范围

`ProductCatalogCard` 当前有两个主要使用位置（都在 `pages/products/index.vue`）：

1. **普通商品库列表 `pageProducts`**：公共行 `row.shared` 来自 browse 接口且带 `productLevel`，有值即显示等级；本地行经 `localCatalogProduct` 转换后无 `productLevel`，不显示。
2. **选品推荐视图 `selectionGroups`**：推荐候选走另一条链路，已在本次补齐——
   - 后端 `OfficeProductDto` 新增 `productLevel` 字段，`RsdpCatalogGateway.toOfficeProductDtos(...)` 用 `dto.setProductLevel(product.getProductLevel())` 填值（`product` 即 `toListItem` 生成的 `ProductListItemDto`）；
   - 前端 `types/office.ts` 的 `Product` 增加 `productLevel?: string | null`，`utils/catalogRecommendationSelection.ts` 的 `candidateToImportedProduct()` 显式写入 `productLevel: product.productLevel ?? null`；
   - 因此推荐卡片同样能显示等级。本地候选（`LocalCatalogReader` 组装的 `OfficeProductDto`）没有该字段，不显示。

**教训**：`ProductCatalogCard` 上的一行 `:level` 绑定不会自动覆盖所有视图，每条数据源的 DTO 与前端映射函数都要单独核对。

另外，`sharedProducts()` 的 `ProductListItemDto` 快照本身有 30 秒有效期，且已改为过期后台刷新（`ProductCatalogBrowseService.sharedSnapshot`），上游刚改等级时列表与详情可能有短暂时间差。
