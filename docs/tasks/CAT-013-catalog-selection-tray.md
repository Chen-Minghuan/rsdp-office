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

## 2026-11-30 评审修复：同组部分已选与子项选品粒度

评审问题 2：同组只选了一部分也会被当成整组已选——「去选品」跳过该组；手动切回这组补选时 targetIds 恒为整组，提交后覆盖已选家具的原选品。需要区分「补选未选家具」和「替换整组」。

修复与新增（后端未改）：

- `catalogSelection.ts`：槽位派生 `selectedItems/unselectedItems`（`productId` 或 `productSelection` 判定，与服务端「待选品」口径一致）；`slotDefaultTargetIds` 默认目标——部分已选只带未选子集，全未选/全已选为整组；`catalogSelectionQuery` 支持显式 targetIds 覆盖；`sameSlotTargets` 改为非空子集匹配，单件与补选子集都能定位所属槽位；`slotItemBadge` 生成「组号-子序号」（组号=槽位顺序）。
- 画布「去选品」落到第一个仍有未选家具的槽位（不再被 `slot.product` 跳过）；商品库槽位点击走同一默认目标，部分已选只补选未选。`CatalogSelectionTray` 部分已选槽位显示「已选 n/m 件」，汇总只统计全部已选槽位；提示行（操作说明与排版未确认门禁）改为绝对定位浮在底部栏上方，不再占底部栏内部高度。
- `CanvasBoard` 新增同组角标独立覆盖层：`1-1、1-2` 统一位于家具内部中心（中心点不随家具自身旋转/镜像移动），仅抵消画布视角旋转，字号与尺寸按 `1/zoom`，`nowrap` 防止靠右家具角标被挤压换行；单件组不标，预览隐藏的家具不留角标。
- `canvas.vue` footer：单选家具显示「单独选品（仅此把）」，targetIds 只带该家具，排版未确认时禁用；多选时不显示。
- 详情页目标组多件时提供「整组 / 仅换此把」应用范围：URL 多件默认整批（补选子集不扩大为整组）；URL 单件默认仅换此把，显式选整组才扩为完整槽位；子项下拉按组号-子序号并标注已选/未选。提交请求与返回商品库的 query 都携带实际应用范围（`productLinkQuery` 支持覆盖），核验中禁用范围控件。
- 服务端 `selectModuleProduct` 原生支持 `applyToSameModules + targetIds=同组子集`，本次无需改后端；楼层/修订号/方案 token 防竞态逻辑不变。

验证（2026-11-30 本机）：

- `corepack pnpm build` 通过。
- `node scripts/e2e-catalog-selection.mjs` 通过，新增断言：同组角标 1-1/1-2 且单件组无角标；画布单选后「单独选品」targetIds=C2，单件 targetIds 仍定位所属槽位；C1 已选、C2 未选时「去选品」targetIds=C2、槽位显示已选 1/2 件、汇总不计入已选；补选提交 `targetIds=['C2']`、`applyToSameModules=false`、C1 的 productSelection 深比较不变；全已选进入详情默认整组替换，切「仅换此把」选 C1 提交 `['C1']`，返回商品库 query 保持 C1；再次进入默认单件，显式切整组后提交 `['C1','C2']`、`applyToSameModules=true`。
- `node scripts/e2e-catalog-floor-race.mjs`、`node scripts/e2e-single-space.mjs`、`node scripts/e2e-workflows.mjs`、`MOCK_API=1 node scripts/e2e-smoke.mjs` 通过；`git diff --check` 通过。
- 未执行真实后端联调；角标位于家具包围盒中心，旋转/镜像下位置不变。本次修复未提交。

## 2026-11-30 PR #35 合并后修复

- 公共库和本地商品详情共用选品区。点击后固定规格 ID 和目标家具，暂时禁用规格与范围控件。选品直接复用模块选品 API 进行服务端校验和持久化。写回前核对发起楼层、画布版本、方案 token 和响应楼层。
- 自动品类筛选按来源应用商品状态条件。选择本地品类时保留本地结果，公共库关闭后可从本地详情绑定实际规格，没有参考价时沿用本地商品选品规则。
- 商品详情返回商品库保留选品上下文。从公共商品跳转到同款本地详情时也保留目标楼层和家具。
- 将提交目标与画布写回条件分开定义。TypeScript 检查确认新增绑定代码的类型错误已消除。工程其他既有类型错误仍有报告。
- 隔离前端构建及选品专项验证延迟保存期间规格固定、关库时本地缺价规格绑定与切层保护。Java 模块推荐和绑定测试 18 项通过。浏览器专项使用模拟 API，未写入真实项目。

## 2026-12-02 底部槽位价格展示修复

- `CatalogSelectionTray.vue` 的全已选槽位第三行不再拼接独立 `rspuId/id`，只显示格式化价格；无有效价格显示“待报价”。商品名称仍可能合法包含商品型号，部分已选槽位仍显示“已选 n/m 件”。
- `catalogSelection.ts` 的代表商品按槽位内家具顺序选择：对当前家具先按 `productId` 查当前商品缓存，未命中再回退该家具的 `productSelection.product` 快照。这修复了后端裁去公共商品快照价格后、缓存已有价格却误显示“待报价”的问题；不是打开槽位时重新请求服务端，也不承诺缓存等于主库最新价。
- 本次只改变展示数据源，不改写选品快照、购物车、方案确认或正式报价核价规则。

### 回归补充与验证

- `e2e-catalog-selection.mjs` 增加已有 `/api/v1/office/products` 的目录 mock，并在价格行使用独立定位：精确验证 `¥1,075`，且价格行不重复显示商品编码。
- 覆盖快照价与缓存价冲突时取缓存价、快照无价时仍取缓存价、公共商品退出缓存后回退快照价，以及本地零价商品显示“待报价”。测试通过 Pinia 构造边界数据，并在 DOM 更新后断言。
- `pnpm build`、`pnpm e2e:catalog-selection`、`pnpm e2e:single-space`、`pnpm e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke` 通过；浏览器 API 均为模拟。
- 未执行真实后端快照裁剪、目录刷新、价格变更或正式报价联调。

## 2026-12-03 PR #54 公共库切换刷新选品价格

- 当前会话成功切换工作区公共库开关后，立即清除选品目录缓存并按新权限重新读取。上一轮目录请求的迟到响应会被丢弃。槽位继续沿用原有的选品快照回退规则，已选状态和正式报价规则保持原有语义。
- 选品专项在同一页面关闭、重开公共库，验证无价格快照的已选槽位先显示“待报价”，再恢复目录价格，选品状态保留。
- 合并候选通过前端构建、选品栏、选品切层、产品选型、效果图入口、账号中心、工作流和模拟冒烟。浏览器使用模拟 API，真实商品源未联调。

## 2026-12-01 分类筛选保持

- 商品库分类筛选在选品上下文里改为以 URL 为准：清空分类时移除 `category` 参数，商品详情「返回商品库」不再从旧参数或槽位恢复；点击槽位仍按该位置的品类筛选，并清空已提交的关键词和智能搜款。
- `e2e-catalog-selection` 增加回归：清空分类 → 进入本地商品详情（详情 URL 无 `category`）→ 返回商品库，分类保持为空且不重新勾选。
- 验证：`npm run build`、`node scripts/e2e-catalog-selection.mjs`、`e2e:workflows`、`e2e:product-filters` 通过；浏览器专项均拦截 API。

## 2026-12-02 子项复制保留原名并归组

- `duplicateFurniture` 不再改写 `label`；新 ID、+200mm 偏移、清除排版分组/选品快照和确认失效行为保持不变。
- 复制件的名称、尺寸、模板、高度和模块快照与原项一致，复用 `catalogSelectionSlots` 归入原底部槽位，画布角标继续使用同组子序号；不从分组键删除名称，避免误并不同名的合法模块。
- `e2e-module-recommendations` 增加复制件原名、已排家具合并、底部槽位数量/计数和同组角标断言。
- 验证：Corepack `pnpm build`、`pnpm e2e:module-recommendations`、`pnpm e2e:catalog-selection` 通过；浏览器专项全部拦截 API。
- 已保存的历史“副本”名称不做自动清理；真实后端页面联调未执行。

## 2026-12-04 选品上下文改用框式推荐

- 选品入口（URL 带 `selectFor=1`）的商品库默认进入"框式推荐视图"：不再走 `/products/browse` + 前端 `matchCatalogCategoryOption` 别名映射，而是直接调用 `POST /api/v1/office/projects/{floorId}/module-recommendations`，由服务端按当前家具的图例 ID/品类 + 真实毫米尺寸核验候选，并按 RSPU 聚合为商品卡片。
- `catalogSelection.ts::catalogSelectionQuery` 不再写 `category` 到 URL；`useCatalogSelection.productLinkQuery` 不再透传 `category/search`。
- 新增 `app/utils/catalogRecommendationSelection.ts::groupSelectionCandidates`：把规格级候选按 RSPU 聚合，保留每商品的最佳适配规格、适配度、匹配原因、适配规格数。
- 新增 `app/composables/useCatalogRecommendationSelection.ts`：详情页共享的框式推荐加载器，按当前 `activeSlot + moduleId` 拉取推荐。
- `pages/products/index.vue`：用 `selectionRecommendationMode` 区分"推荐视图"和"普通浏览"。点底部槽位进入推荐视图；用户用搜索框、改分类/颜色、智能搜款、高级筛选、点"退出推荐"按钮都会退出推荐视图，回到普通 `/products/browse`；选品上下文（`selectFor/zoneId/targetIds`）在两种视图下都保留，商品卡片继续携带选品 query。搜索框、分类、颜色、高级筛选、组合、收藏夹、公共库开关在选品上下文里都可用。
- `pages/products/[rspuId].vue`、`pages/products/local/[productId].vue`：选品激活时调用同一推荐，规格面板只保留推荐链路核验通过的规格，并提供"适配当前家具的规格"清单（可点选切换）；"选择该商品"仅在选中规格属于适配清单时可用。
- `components/products/CatalogProductSpecifications.vue` 增加 `alwaysShowSelect` 属性，选品模式即便只有一条适配规格也渲染下拉，便于在核验期间禁用断言。
- `CatalogSelectionTray` 提示行更新为「单击底部位置切换家具，列表按框式推荐规则展示适配商品」。
- 普通商品库入口（不带 `selectFor`）行为完全不变。

### 验证（2026-12-04 本机）

- `corepack pnpm build` 通过。
- `corepack pnpm e2e:catalog-selection` 通过：选品模式默认进入推荐视图；点退出按钮回到普通商品库，selectFor 上下文保留，卡片仍可进详情选品；搜索框/分类/颜色/公共库开关在选品上下文里都可用；切槽位重新进入推荐视图；无候选时显示空态；详情规格面板只显示适配规格，"适配当前家具的规格"清单按推荐顺序展示，核验期间下拉禁用；补选/整组替换/部分已选覆盖语义保持；关库后框式推荐返回本地候选并绑定本地规格。
- `corepack pnpm e2e:catalog-floor-race` 通过。
- `corepack pnpm e2e:single-space`、`e2e:product-scheme`、`e2e:scheme-render-entries`、`e2e:workflows` 通过。
- `MOCK_API=1 corepack pnpm e2e:smoke` 通过。
- 所有浏览器断言均拦截 API；未执行真实后端联调。
