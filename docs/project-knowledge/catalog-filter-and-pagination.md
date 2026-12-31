# 产品库平铺筛选、每页数量与商品等级显示契约

更新日期：2026-12-31。参考原型为《产品库目录页样板》。本轮改动由多个任务并行实现：筛选栏、分页控件与后端筛选细节由对应模块维护，本文记录跨模块协议、行为边界以及本次核对到的卡片和顶栏实现，不代表已完成端到端验收。

## 左栏筛选交互协议

左栏由原来的“两个下拉 + 全部筛选抽屉”调整为按组分组的平铺筛选，视觉以原型为准（淡紫底、紫色描边与文字的选中态）：

- 分组顺序为：产品等级 → 空间场景 → 产品品类 → 商品分类（字典单选）→ 颜色材质 → 功能特点 `features` → 尺寸分类 → 桌脚分类 → 收纳分类。颜色材质组只保留“快捷颜色单选 + 材质多选”两个子组，不再单独展示 `facets.groups.colors` 规格色多选，避免颜色入口重复。
- **颜色筛选只有一个入口**：取 facets 顶层 `colors`，绑定 `color` 做单选 chip（再点取消），走 `submitBrowseFilters()`。它是快捷筛选，不进入 `appliedFilters.colors`、不激活 `advancedActive`，因此不会把本地商品排除出结果，公共库关闭时仍可用于本地商品。**颜色已改为单色语义**：后端 `CatalogColorWords` 把原始颜色文本按 `+`、空格、`/`、`，`、`、` 拆成颜色词，过滤灯带、电力轨道、轨道、副柜、升降台、电机、烧水壶、茶盘、铝框、钢脚、生态皮、图样、手绘等配置/工艺词，并先剥离「实色漆/混纺」工艺后缀，facets 只返回单色选项；公共库在 `matchesSharedFilters` 按词集匹配，本地库在 `LocalCatalogReader.parameters` 把选中的颜色词映射回包含它的原始颜色文本集合、以 `IN (:colors)` 下推，复合写法（如「胡桃色 黑色」）的商品点任一单色都能命中。前端 `utils/catalogColorSwatches.ts` 只处理单个颜色词：先查近似色词典，未命中剥掉末尾「色」与工艺后缀后按词根兜底（优先词尾色根），完全无法识别的词只显示文字、不画色块；每个 chip 一个**圆形**色块（`border-radius: 50% !important` 覆盖全局直角），白/浅色块加深细边框。组标题为 12.5px/600 `var(--color-ink)`，子标题 11px/500，组间距 14px，「清空」保持 10.5px。同义写法（黑/黑色、灰/灰色、胡桃/胡桃色）在后端按忽略末尾「色」的匹配键归并为一个选项；前端色块只在精确词典未命中时看词尾主色根，不再做“包含任意色根”的宽泛匹配，避免多字色名被涂成无关颜色。
- **材质为公共多选**：`materials` 含派生标签（真皮、软包面料、实木木质、玻璃展示），与等级、空间、品类、`features`、尺寸、桌脚、收纳一样属于高级筛选（组内 OR、组间 AND），点击即走 `changeFilters()`。
- 每组标题右侧“清空”只清该组，其中“颜色材质”清空同时清快捷颜色与材质多选（一次列表请求）；组内选项过多、高度超过约 6 行（`max-height: 188px`）时在组内滚动，不提供“展开全部”。
- 左栏底部提供“全部清除”，一次清空所有筛选条件（含关键词与分类）；每组选项以 facet 返回为准，前端不写死 `features` 等选项列表。

### 颜色旧值兼容与 facets 性能协议（并行实现中，本文未验证完成态）

以下条目由并行任务实现，按既定协议记录；撰写本文时工作区快照可能仍处于改动过程中，不作为已完成或已验收声明：

- **旧组合颜色值兼容**：单色选项之外的旧组合颜色筛选值（如「纳柯+液态银」，常见于旧缓存或旧链接）继续按 `CatalogColorWords` 拆词后“所有颜色词都命中”（AND）匹配，而不是拆成任一命中或直接判空。当当前 `color` 值不在 facets 返回的单色选项中时，左栏显示一个可取消的“当前值” chip，用户点击可取消该颜色并恢复查询；`CatalogColorWords.matches` 已采用筛选值拆词后 `containsAll` 的 AND 语义，左栏“当前值” chip 的落地仍需随前端统一验证。
- **facets 快照过期后台刷新**：后端筛选快照 TTL 过期后不再阻塞当前请求同步重建，而是先返回旧快照、后台异步刷新（stale-while-revalidate）。
- **派生结果缓存**：facets 派生计算结果按 `search + 快照版本` 作为缓存键复用，同一关键词和快照版本不重复做派生统计。
- **前端刷新体验**：重新拉取 facets 期间保留旧筛选分组与选项，不清空闪烁，并在筛选区提示「筛选选项更新中…」；请求结束（成功或失败）后结束该提示，错误仍走现有错误提示/重试。
- **时效边界**：由于快照存在过期判断与后台刷新窗口，商品刚录入后筛选 facets（新分类、颜色词、材质/功能计数等）可能滞后一个刷新周期才出现，不能把 facets 描述为录入后严格实时。


## 后端筛选参数扩展协议

商品分页/筛选请求（如 `GET /api/v1/products/page`，查询参数绑定 `CatalogProductPageRequest`）在原有字段上扩展以下枚举与维度：

1. `spaceTypes` 新增：`LIVING`、`DINING`、`STUDY`、`BEDROOM`、`COMMERCIAL`、`MEDICAL`、`VILLA`、`SPECIAL`。
2. `productTypes` 新增：`FILE_CABINET`、`COUNTER`、`COFFEE_TABLE`、`BED`；既有编码 `CHAIR` 显示为“椅子”，`SOFA` 显示为“沙发”。
3. 材质（`materials`）新增派生标签：真皮、软包面料、实木木质、玻璃展示。
4. 新增 `features` 维度，查询参数为数组 `features: string[]`：

| 编码 | 中文标签 |
| --- | --- |
| `CABLE_HOLE` | 带穿线孔 |
| `UPHOLSTERED_SEAT` | 软包坐卧 |
| `NAP` | 可午休 |
| `TABLE_TOP` | 桌几台面 |
| `LEISURE` | 休闲放松 |
| `MODULAR` | 模块组合 |
| `TUCK_UNDER_DESK` | 可推入桌底 |
| `FOLDABLE` | 可折叠伸缩 |
| `SPACE_SAVING` | 省空间 |

`features` 与派生材质标签不是独立的商品录入字段，而是由后端按品类和商品名关键词派生；前端只传编码并展示中文标签，不在浏览器重复实现派生规则。

## 每页数量与分页协议

- 前端每页数量默认 `100`，下拉选项为 `100 条 / 150 条 / 200 条 / 自定义`；选自定义后输入 `1–500` 整数，回车或失焦应用并经 `normalizeCatalogPageSize` 归一化（非法/越界回退 `100`）。切换每页数量回第 1 页。
- 取消原先按视口/滚动区高度自动计算每页容量的行为，每页数量不再随窗口尺寸或网格列数自动改变；旧列表缓存中的 `pageSizeMode: 'auto'` 恢复时一律按 `manual` 处理。
- **每页条数属于显示偏好（并行协议，未验证完成态）**：跨账号保留、仅保存在当前页面 JS 生命周期的内存缓存中，不写入 `localStorage`/`sessionStorage`；切换账号后仍沿用该内存偏好，整页刷新后重置回默认 `100`。
- 后端分页 `size` 上限由 `100` 放宽到 `500`，合法范围为 `1–500`；前端自定义输入和后端校验保持同一上限。

## 商品卡片等级显示

`ImportedProduct.productLevel` 类型为 `string | null | undefined`，是公共库商品自带的单值等级；本地商品没有该字段。展示链路不请求规格接口，也不把单值扩成多档等级：

- `ProductCatalogTile` 新增可选 prop `level?: string | null`。
- `ProductCatalogCard` 通过 `:level="product.productLevel"` 传给 `ProductCatalogTile`：普通商品库 browse 的公共商品行可显示；选品推荐视图虽复用 `ProductCatalogCard`，但当前 `candidateToImportedProduct` 未写入 `productLevel`，实际暂不显示等级，详见 [商品卡片等级显示链路与边界](product-level-display.md)。
- `Tile` 对 `level` 去首尾空白后非空时，在商品名与 `#metadata` 插槽之间渲染字母标签：字号 `10.5px`、中性灰文字（`text-neutral-500`），无紫色填充，标签 `title` 为“S级”“A级”等（即 `${level}级`）。
- `level` 为空、空白或缺省时完全不渲染该容器，不保留占位高度；因此本地商品自然不显示等级。
- 商品卡与组合：商品卡「加入组合」按钮与 `bundle` emit 已从 `ProductCatalogCard.vue` 移除（本次只读核对到的快照状态），加入组合改为拖拽商品卡到 `ProductComboPanel`，面板 drop 逻辑不变；但部分 e2e（如 `e2e-catalog-selection.mjs` 仍有 `getByRole('button', { name: /加入组合/ })` 点击）尚未同步，未运行验证。等级行在 `NuxtLink` 内，不影响收藏、价格展示与拖拽逻辑。

## 全站顶部导航选中态

`AppTopbar.vue` 中 `NuxtLink` 在命中当前入口时输出 `aria-current="page"`，选中样式使用 `.topbar-link[aria-current='page']`：

- 背景 `var(--color-accent-tint)`、文字 `var(--color-accent-ink)`，图标 `:deep(.topbar-nav-icon)` 同为 `var(--color-accent-ink)`；底部紫色下划线改用 `.topbar-link[aria-current='page']::after`（`position: absolute; left/right/bottom: 0; height: 2px; background: var(--color-accent)`）实现，因为全局 `box-shadow: none !important` 会清掉阴影式下划线。下划线位于底部内边距区域，不占布局高度也不压文字。
- 该规则对 6 个导航入口一致生效；待开发入口渲染为 `<button class="topbar-link">`，没有 `aria-current`，不会误中选中样式。未选中项、hover、响应式字号与间距保持原状。

## 已知边界

- 公共高级多选筛选（含 `materials` 材质、`features` 及等级/空间/品类/尺寸/桌脚/收纳）生效时，本地商品不参与结果（`matchLocal && !advancedActive`），这是后端既有行为，本期保留并在左栏标注；快捷颜色与商品分类属于非高级筛选，不会触发本地商品退出。
- 派生材质标签与 `features` 依赖商品名称关键词：商品命名不规范或缺少关键词时会落入未标注/未归类，不能视为精确属性识别。`derivedMaterials` 的“软包面料”关键词包含单字「布」，会子串命中商品名中的「扪布」，存在误标可能。品类按“先具体后笼统”拆出 `FILE_CABINET/COFFEE_TABLE/COUNTER/BED` 后，原按 `CABINET/DESK` 大类筛选的口径也会相应变化（详见学习记录中的 PR 声明清单）。
- 单值 `productLevel` 只表示商品级等级，不展示规格级多档等级；需要规格级差异时须另行定义数据契约。

## 2026-12-31 合并后修复

- 公共商品列表及联想使用的快照在回源读取后 30 秒进入后台更新期，最长使用两分钟。超限的列表请求等待当前刷新或直接回源。失败时不返回旧公共商品，公共部分也不计入结果总数，并标记公共库暂不可用。筛选选项可以在后台更新期间保留上次的内容。
- 同名的本地字典分类、公共目录路径和公共品类分别按各自的筛选值保留。本地分类显示字典名称和编码。公共库关闭、降级或正常加载时，都用同一规则把组合颜色展开为单色选项。
- 点选筛选组与移除已选标签都以最新待提交的筛选条件为基础。旧请求结束时沿用列表请求次序校验。

## 验证状态说明

本次卡片、顶栏改动仅做代码静态核对与差异检查；按并行任务约定未在本分支工作区运行 `pnpm build`、dev server 或 Playwright e2e，筛选交互、分页切换和跨服务结果需统一构建后回归确认。
