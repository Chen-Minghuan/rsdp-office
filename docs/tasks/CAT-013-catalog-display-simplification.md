# CAT-013 商品信息显示精简

状态：已编码，模拟与单测验证通过；真实联调与业务验收未执行
更新日期：2026-11-30
基线/交付版本：`upstream/main`（`e4c8599`）
关联：[商品入库与上下架](../product-requirements.md#2-商品入库与上下架)、[CAT-007 新商品确认后直接上架](CAT-007-publish-on-entry.md)、[CAT-011 产品库布局重排](CAT-011-product-catalog-layout.md)、[CAT-012 商品库智能搜索与筛选器](CAT-012-smart-search-filter.md)

## 需求与结论

来自《商品信息显示修改》：商品库不展示商品编号和品类，只显示名称；只显示在售，不再提供上
架/下架概念（入库即上架）；展示材质、不展示商品来源；商品记录仅经销商主号或录入员可见。

与用户确认后的边界：

- 非在售商品从商品库列表和筛选计数中过滤，底层可售状态校验保持不变。
- 商品卡片保留价格，仅去掉编号、品类、来源与在售标签。
- 编号/品类隐藏范围是商品库卡片，收藏夹列表和组合选品列表仍显示编码与在售状态。
- 公共商品详情页顶部「RSDP 商品」标识保留，只删除「商品来源」字段。

## 实施

- `ProductCatalogBrowseService`：新增 `SHARED_STATUS = "active"` 常量，`page`/`facets` 不
  再接收状态参数，快照与筛选窗口一律按在售读取并在行级再过滤一次；分页响应删除
  `activeTotal`。上下架仍由 RSDP 主库管理，Office 侧不再有该入口。
- `ProductListItemDto` 与 `RsdpCatalogGateway.toListItem`：列表项不再携带创建/更新时间。
  共享快照是按账号缓存 30 秒的跨请求对象，若改为运行时按权限置空会把一个账号的权限结论
  泄漏给另一个账号，因此在 DTO 层直接去掉字段。
- `ProductQueryService.getProductDetail`：详情每次新建 DTO，可按当前用户裁剪。用
  `LocalProductService.canWrite`（经销商主号或本区录入员）判断，非授权账号返回空的
  `createdAt`/`updatedAt`/`deletedAt`。列表已不下发时间戳，这里是唯一出口。
- `ProductCatalogBrowseController`：移除 `status` 请求参数。
- 前端：`ProductCatalogTile` 去掉 `code`；`ProductCatalogCard` 只保留名称、价格和必要标识；
  `LocalProductWorkspace` 卡片去掉厂内型号与品类；`products/index.vue` 删除在售统计、在售
  状态筛选及其在请求键、翻页重置、清空筛选中的全部引用；`useOfficeApi` 与
  `imported-products.ts` 同步契约；`app/utils/catalogSource.ts` 已无引用，删除。
- 详情页：删除「商品来源」字段，保留「RSDP 商品」标识；「在售」标签只在真的在售时显示，
  不再出现「非在售」；「商品记录」按后端返回的时间戳条件渲染。
- `CatalogProductSpecifications`：规格缺少材质时直接回落商品主档材质，替换原「见商品资料」
  占位文案（材质主档显示本身已由 `e4c8599` 完成）。

## 验证

实际执行（2026-11-30 本机）：

- `mvn -f backend/pom.xml -Djava.awt.headless=true test`：526 项，0 失败、0 错误、14 跳过；
  跳过项含未配置 `RSDP_TEST_POSTGRES_URL` 的数据库专项，不计为真实集成验收。
- 新增 `ProductCatalogBrowseServiceTest.catalogOnlyOffersSharedProductsThatAreOnSale` 锁定
  列表只出现在售公共商品；新增 `ProductQueryServiceRecordsVisibilityTest` 用角色矩阵
  （DEALER／录入员开关／普通成员／系统管理员／未登录）锁定商品记录门控。
- `pnpm build` 通过。
- 用最新构建产物启动预览服务（3015），`e2e:workflows`、`e2e:product-filters`、
  `e2e:product-combos`、`e2e:favorites-page`、`e2e:workspace-isolation`、
  `e2e:project-refresh` 和 `MOCK_API=1 e2e:smoke` 通过，脚本均拦截 API。工作流新增卡片不含
  编号、商品库不含「非在售」字样、普通账号无商品记录、经销商或录入员有商品记录、
  规格材质回落及详情页无商品来源的断言；筛选专项把总数改为按在售基础集（100→90）。
  控件与标签回归后复跑，结果见「追加修订」。
- `e2e:product-scheme` 失败于自选组合的 404 错误态断言。已用 `git stash` 回到基线 `e4c8599`
  重新构建复跑，同样失败，判定为本分支既有问题，未随本次改动引入，也未在本轮排查。
- 文档：`git diff --check` 通过；本轮未做数据库迁移、主库写入、远程发布或服务重启。

## 追加修订：在售状态控件与标签回归后删除

用户一度要求把「在售状态」控件加回商品库并让卡片显示「在售」标签，据此做过一版（下拉只留
「在售」一项、只读；公共卡片恢复「在售」标签）。用户在页面上确认后要求两者都删除，该版已
全部回退：商品库不再有在售状态筛选控件，公共商品卡片也不再有「在售」标签，回到上文口径。
最终态复跑（2026-11-30 本机）：`pnpm build` 通过，`e2e:workflows`、`e2e:product-filters`
和 `MOCK_API=1 e2e:smoke` 通过；后端未改动，Java 全量未重跑。

## 2026-12-01 合并 upstream/main（62dd2b1）

主分支新增本地商品选品、描述/参考图搜款、底部选品栏与 Office 展示价，和本任务在 13 个文件发生内容冲突。合并保留这些新能力，同时维持本任务契约：浏览接口不接收状态参数，普通分页、高级筛选和智能搜款均只返回在售公共商品；卡片不恢复编号，商品记录仍按权限裁剪，详情材质回落与选品/价格功能并存。同步修正 `ProductQueryService` 双依赖构造、`useProductScheme` 浏览调用及选品专项中已删除状态控件的旧断言。

实际验证：Java 全量 556 项，0 失败、0 错误、14 跳过；前端 `pnpm build` 通过；`e2e:product-filters`、`e2e:workflows`、`e2e:product-combos`、`e2e:product-scheme`、`e2e:catalog-selection`、`e2e:favorites-page` 与 `MOCK_API=1 e2e:smoke` 通过，均使用模拟接口。真实 RSDP 商品源联调与业务验收仍未执行。

## 未覆盖

- 真实 RSDP 商品源下的列表过滤、商品记录字段裁剪与材质回落未联调验收。
- 未配置独立 lint/typecheck 与统一 CI，本轮未执行这些检查。

## 2026-12-01 PR #38 合并修复

- Office 新商品手工保存或 Excel 确认导入后，在同工作区直接可用。Office 商品库没有上下架操作，公共目录按 RSDP 的可用状态展示。
- 普通分页的「商品总数」使用 RSDP 的在售总数加本地商品总数。关键词匹配数独立统计。分类及高级筛选沿用过滤后的在售基础集。
- 普通成员从公共商品详情读取不到商品、规格和图片的记录时间。经销商主号与获授权录入员可按实际记录回读。
- 隔离 PostgreSQL 验证新商品保存后普通成员立即可从目录回读商品与规格。Java 测试 558 项，0 失败、0 错误、7 跳过。前端构建和工作流、筛选、选品、方案及冒烟模拟回归通过。真实 RSDP 及生产环境未联调。
