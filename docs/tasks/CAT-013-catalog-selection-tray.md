# CAT-013 商品库底部选品栏

## 目标与范围

按设计方案重做「产品选型 → 商品库 → 商品详情」的选品动线：

- 产品选型底部的家具栏改为更大的选品槽位，只保留一个全局「去选品」按钮；不再为每个槽位提供独立「去选品」。
- 首次点击「去选品」按底部栏顺序落到第一个尚未选品的位置（全部未选时即第一个），进入商品库后自动按该位置的品类预筛选。
- 去选品前校验当前空间排版：当前空间全部家具 `layoutConfirmed` 后才允许进入商品库；未确认时按钮禁用并提示先确认排版，避免进入详情后才被后端拒绝。
- 商品库底部沿用同一选品栏，但仅在 `selectFor=1` 的选品入口显示；直接打开商品库不显示。
- 商品库底部栏单击槽位切换目标位置，并按该位置的品类筛选商品；右侧提供「返回产品选型」。
- 商品卡片仍进入商品详情；详情页右下角新增「选择该商品」，按当前规格核验后写入对应槽位，返回商品库即可在底部栏看到已选商品。
- 本次不改动产品选型最底部的风格与操作按钮（现代简约/暖木自然/深色商务/3D 白模/AI 效果图/去项目清单确认/生成记录）。

## 实现

- `app/utils/catalogSelection.ts`：槽位分组（沿用 label+w+h+模板+高度的组合键）、品类解析、已选商品取家具 `productSelection` 快照或商品缓存、选品 query 构造。
- `app/composables/useCatalogSelection.ts`：URL 上下文（`selectFor/floorId/zoneId/targetIds/category/search`）、按需加载楼层画布、当前槽位与第一个未选槽位、进入商品库/切换槽位/返回产品选型。
- `app/components/OfficeCanvas/CatalogSelectionTray.vue`：产品选型与商品库共用的底部栏。槽位展示预览/已选商品、同组件数、待选品状态；`canvas` 模式保留单击选择、双击替换、右键改尺寸，`catalog` 模式单击切品类。
- `CanvasFurnitureStrip.vue`：改为渲染共用底部栏，移除每个槽位内的旧「去选品」，全局按钮由槽位顺序决定首个目标；进入前校验当前空间全部家具已确认排版，未确认时禁用按钮并提示原因。
- `ProductCatalogCard.vue`：新增 `linkQuery`，选品上下文的商品卡片链接保留 `selectFor` 等参数；移除旧的卡片内「绑定到当前家具」入口。
- `pages/products/index.vue`：选品入口显示底部栏并加载当前楼层画布；槽位切换写入 query，页面按品类筛选并保持 `active`；移除旧的选品横幅与内联绑定弹窗。
- 商品库品类匹配：家具分类与商品库分类路径用词不一致（如「高管桌」对应「班台/大班台」），`matchCatalogCategoryOption` 先按完整路径匹配，再按分类段和别名表匹配；匹配不到时不把家具名当商品搜索词，而是清空筛选、显示全部在售并提示可手动选择分类。
- `pages/products/[rspuId].vue` + `CatalogProductSpecifications.vue`：规格选择状态提升到页面，右下角「选择该商品」复用模块推荐/选品接口；成功后回到商品库，底部栏对应槽位显示已选商品。
- `app/composables/useModuleProductBinding.ts`：详情页选品的核验与写回。先保存画布草稿并调用 `module-recommendations` 获取当前模块候选，按规格/RSPU/名称匹配，再调用 `module-products` 批量绑定同组家具；沿用 `applyModuleProductSelection` 写回画布、修订号、商品缓存与选品清单。

## 数据与约束

- 槽位与家具分组一一对应；绑定沿用后端模块选品接口，同组多件通过 `targetIds` 一次写入，不新增家具、不改变几何。
- 详情页按钮仅在选品上下文存在时出现；排版未确认、规格不匹配、待报价或无候选时给出明确错误，不静默回退。
- 商品库刷新后仍可从服务端画布恢复已选商品；直接访问商品库不加载选品画布。
- 本地商品详情页（`/products/local/[productId]`）本次未接入「选择该商品」，选品动线当前面向公共库 RSPU 详情。

## 验证（2026-11-30 本机）

- `corepack pnpm build` 通过。
- `node scripts/e2e-catalog-selection.mjs`（新增 `e2e:catalog-selection`）通过：直接进商品库无底部栏；家具初始未确认排版时「去选品」禁用并提示，确认后按钮恢复可点；产品选型仅一个全局「去选品」；首次落位 `targetIds=C1,C2` 且品类为 `椅类`；商品库点击槽位切换为 `D1/职员桌` 并回切；`G1/高管桌` 按别名匹配到「家具 / 桌类 / 大班台」；无对应品类的 `X1/前台工位` 清空筛选、显示全部在售并提示，不再用家具名搜索商品；商品卡片进入详情；详情「选择该商品」按规格 `WG-1938-V001` 批量写回 C1/C2、D1 不受影响、几何不变、购物清单 2 行；返回商品库后槽位显示已选商品且计数为 1/4。API 全部模拟。
- `node scripts/e2e-single-space.mjs` 通过（底部栏分组选择、双击换品等回归；选择器改为槽位 testid）。
- `MOCK_API=1 node scripts/e2e-smoke.mjs` 通过。
- `node scripts/e2e-workflows.mjs`、`node scripts/e2e-product-filters.mjs`、`node scripts/e2e-scheme-render-entries.mjs` 通过。
- 未执行真实后端联调与真实商品数据验收；本段记录时的改动已提交并推送为 `feature/catalog-product-bind`（PR #35），后续评审修复见下节。

## 2026-11-30 评审修复：选品响应绑定发起楼层

评审指出：在商品详情点「选择该商品」后立即切换楼层，迟到的一层选品响应会覆盖二层画布；随后切层触发的保存又把一层对象写进二层的保存接口。

原因：`api.recommendModule` / `api.selectModuleProduct` 在发请求时按当前 `workspace.currentFloorId` 解析楼层，`applyModuleProductSelection` 又无条件写入「当前」store，请求与写回都不认发起时的楼层。

修复（后端未改）：

- `useModuleProductBinding.ts`：发起时固定 `{ floorId, zoneId, targetIds, canvasRevision, schemeToken }`，草稿保存后、推荐返回后、选品返回后各校验一次；任一不匹配即清空推荐与上下文，并提示「楼层或方案已变化，本次选品结果未写入当前楼层，请重新进入选品。」
- `useOfficeApi.ts`：`recommendModule(body, floorId)` 显式接收楼层；`selectModuleProduct(body, { floorId, schemeToken })` 显式传楼层与方案 token（显式 `null` 也照传），不再在调用时读当前 store。
- `useRecommendationDraft.ts`：草稿保存接收发起楼层，楼层已切换时直接报错，不写当前楼层的本地缓存。
- `moduleProductSelection.ts`：`applyModuleProductSelection(store, response, expected?)` 传入发起上下文时，楼层、修订号、方案 token 任一变化即返回 `false`，不写对象、修订号、商品缓存与选品清单。
- 服务端一层仍会在迟到响应到达后完成绑定，前端只是不把它写进二层。

验证（2026-11-30 本机）：

- `corepack pnpm build` 通过。
- `node scripts/e2e-catalog-floor-race.mjs`（新增 `e2e:catalog-floor-race`）通过：一层 `module-products` 延迟 1200 ms，响应等待期间切到二层——页面提示楼层或方案已变化，二层 store 与本地缓存都不含一层对象，切回一层触发的二层保存请求也不含一层对象，服务端一层仍完成选品。反向验证：临时去掉后置校验后该脚本在「提示未出现」处失败，恢复后通过。
- `node scripts/e2e-catalog-selection.mjs` 通过（选品底部栏回归不受影响）。
- 本次修复代码未提交。
