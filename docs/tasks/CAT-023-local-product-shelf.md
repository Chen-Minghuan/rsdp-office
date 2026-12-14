# Office 本地商品上下架

状态：已实现并通过专项验证；真实业务联调待验收。

更新日期：2026-12-07。分支 `hxy/shelf`，基于 `dev/hxy`（= `upstream/main` @ `427a31d9`）。

## 目标

本地商品库在「确认入库即上架」之外，增加显式的单件/批量上架、下架：

- 单个与批量共用一套后端逻辑（单个即数量为 1 的批次）。
- 整批原子：一件冲突整批回滚，明确提示「本次未下架任何商品」。
- 逐商品 revision 校验；已是目标状态按幂等成功处理，不重复 bump。
- 排序加锁 + 批次 `batchId` 幂等，支持网络重试。
- 下架不级联删除：购物车、画布、已确认报价、方案快照保留。
- 已下架商品退出新选品与新报价；已选方案保留，报价/方案确认时拦截。

## 接口

`PUT /api/v1/office/local-products/shelf`

请求：

```json
{ "batchId": "uuid", "shelfStatus": "off", "products": [{ "id": "LOCAL-A", "revision": 3 }] }
```

响应：

```json
{ "batchId": "uuid", "shelfStatus": "off", "products": [{ "id": "LOCAL-A", "shelfStatus": "off", "revision": 4 }] }
```

约束：1–100 件、ID 去重、全部属于当前工作区、`requireWriter()`、逐商品 revision、`batchId` 幂等。

列表接口 `GET /api/v1/office/local-products?status=on|off`，响应新增 `onCount`/`offCount` 供页签计数。

## 数据变更

- `office_product.shelf_status`：`on`/`off`，默认 `on`，带检查约束与 `(workspace_id, shelf_status, updated_at desc, product_id)` 索引。
- `office_product_shelf_batch`：`(workspace_id, batch_id)` 主键，存操作人、目标状态、请求哈希与结果 JSON，用于幂等重放。

迁移：`backend/src/main/resources/db/migrations/20261204_office_product_shelf.sql`，已在 `SchemaInitializer` 注册。

## 并发与可用性

- 批量下架先按 `product_id` 排序再 `SELECT ... FOR UPDATE`，与后续报价确认的行锁顺序保持一致，避免死锁。
- 选品/报价的商品解析统一走 `LocalCatalogReader.activeVariants`、`browseRows`、`findByIds` 等，新增 `p.shelf_status = 'on'` 过滤：
  - 下架后 `currentProductVariant` 返回 null → 选品绑定与方案确认报「商品已不可用」。
  - 报价 `QuotationCatalog` 读不到本地商品 → 报价确认报「商品已下架或不在当前商品目录，需重新选品」。
- 上架要求至少一条有效规格；下架不校验价格与引用。
- 审计：仅真实发生 on↔off 翻转的商品写 `PRODUCT_SHELF_CHANGED`，幂等 no-op 不写。

## 验证

- 2026-12-07 修复后：`mvn -f backend/pom.xml test` 683 项，0 失败、0 错误、67 跳过（未配置 `RSDP_TEST_POSTGRES_URL` 的数据库专项）；`LocalProductShelfPostgresTest` 与 `ProductSyncStorePostgresTest` 在临时 `pgvector/pgvector:pg16` 上实际执行 21 项，0 失败、0 错误、0 跳过，覆盖新增的删除墓碑、存量回填、下架后旧 revision 保存 409、墓碑商品不被同步重建。
- Java 主/测试源码编译通过；`git diff --check` 通过。
- 2026-12-04 基线：`mvn -f backend/pom.xml clean test` 退出码 0（本地环境需先 clean，否则 `target` 里残留旧 class 会触发 surefire 发现失败）。
- 新增 `LocalProductShelfPostgresTest`（Postgres 门控）：单件幂等、旧 revision 整批回滚、混合状态幂等、重复 ID/缺件整批拒绝、同 batchId 不同内容 409、100 件上限、上架需有效规格。
- 作者后端修复阶段未执行前端构建；后续复审和合并候选已完成构建与模拟 UI 验证，见下文。真实业务联调未执行。

## 2026-12-07 修复：删除后同步重导与并发保存

- **删除后的同步重导**：旧实现删除或遗漏同步检查点，不能持久记录用户的删除意图；`needsSync` 会将缺失记录视为待同步商品，来源后续更新时也可能重导。现在删除时保留同步记录并写 `deleted_at` 墓碑；`needsSync` 和 `apply`（锁内复查）都跳过墓碑商品，源端后续 revision 变化不再把它插回来，也不会默认 `on` 上架。存量已删除商品由迁移回填墓碑。
- **并发保存漏检**：`save()` 已经在工作区 advisory lock 内读 revision，但 `shelf()` / `delete()` 未拿同一把锁，且保存的 UPDATE 不带 revision 条件；出现“保存先读、下架先提交”的窗口时两边都成功。现在 `shelf()` / `delete()` 与保存、同步统一使用 `office-local-products:<workspace>` advisory lock；保存的 UPDATE 增加 `revision` 条件并校验影响行数，0 行返回 409。
- 迁移：`backend/src/main/resources/db/migrations/20261207_office_product_sync_tombstone.sql`，已在 `SchemaInitializer` 注册。
- 语义：墓碑永久阻止自动回导；需要恢复时需显式清理 `deleted_at`，当前不提供页面入口。
- 测试：`LocalProductShelfPostgresTest` 新增删除墓碑、下架后旧 revision 保存 409；`ProductSyncStorePostgresTest` 新增墓碑商品不被同步重建。

## 未覆盖与后续

1. 报价确认目前只锁楼层、未按 `product_id` 排序锁商品行；批量下架侧已按序加锁。极端并发下「报价先读到 on、随后下架提交」的窗口未完全消除，需要时在报价确认入口按同样序锁本地商品行。本轮已消除保存与上下架/删除之间的同类窗口。
2. 前端页签、单件下架、批量上架、状态计数和下架商品删除已通过模拟 UI；真实后端和图片服务的端到端业务验收仍待执行。
3. 「一键下架当前筛选结果」首期不做。

## 2026-12-07 PR #72 合并与需求对齐

用户在复审后明确要求合并本 PR，本地商品的上下架和已下架删除成为当前需求；新商品确认入库后默认上架继续保留。同步更新项目规则、产品需求、架构和文档入口，明确公共主库状态仍由 RSDP 管理、系统管理员跨工作区入口只读、下架不移除旧方案家具及删除后禁止自动回导。

复审 `48d24a8c` 时，前端构建、上下架与同步数据库专项 21 项、并发/映射商品删除的两项额外复现场景及上下架/删除模拟 UI 通过。扩展数据库检查 45 项中 44 项通过，1 项收藏搜索断言失败与先前基线一致，不计为本 PR 新增失败。真实业务服务未重启，未执行部署或真实商品操作。

合并候选验证：与最新远端主分支及已有本地价格展示提交整合后，`corepack pnpm build`、独立端口上的 `corepack pnpm e2e:workflows` 和上下架/删除专项模拟 UI 通过；后者覆盖单件下架、批量上架、状态计数、下架商品详情删除及返回列表。两类 UI 均拦截 API。后端代码与已完成数据库复审的 `48d24a8c` 一致，本轮未重复运行数据库测试。文档相对链接及差异检查通过。

## 2026-12-08 PR #75 浏览缓存复审

本地商品页只恢复当前账号的列表快照，返回时沿用搜索、页码和上下架筛选后台刷新，录入权限以本次列表响应为准。账号切换使之前的列表、编辑与 Excel 导入回调失效。商品库按发出请求时的选品目标和查询条件接收结果，本地智能搜款过期返回业务码 410，页面退出本次搜款并重新加载普通列表。

生产构建、商品工作流、选品栏和商品筛选模拟回归通过。新增检查覆盖同账号返回刷新、换号后隔离和智能搜款过期。Java 商品库查询及款式推荐专项共 26 项通过。真实账号和商品服务联调待验证。

## 2026-12-08 PR #75 筛选重置与会话失效

商品库「清空条件」统一重置关键词、分类、颜色、高级筛选及页码，等 URL 选品条件同步后发起一次完整查询，避免字段监听器提前消耗待应用的筛选。Office API 对 HTTP 401 和业务码 401 统一清除当前用户状态并跳转登录，显示会话失效提示，保留当前路径供重新登录返回。模拟 UI 增加清空后实际请求参数与缓存恢复 401 跳转验证；真实后端会话过期联调待验证。

## 2026-12-08 PR #75 跨账号 401 复审

旧标签页请求收到 401 时先查询 `/api/auth/me`。若当前 Cookie 已切换到另一个账号，更新账号状态并刷新商品页，按新账号重新加载列表；只有会话确实失效才清除用户并跳转登录。会话检查遇到临时网络错误时沿用普通请求错误处理。模拟 UI 覆盖 A 标签请求 401、会话已切到 B，以及会话确实失效两条路径；真实双标签联调待验证。

后续复审补充了请求发出时的会话代次。登录、退出或 `/api/auth/me` 确认账号变化时递增代次；迟到的旧代次 401 在查询会话前直接丢弃，查询会话期间发生切换也不再覆盖新账号。模拟 UI 增加 A 请求挂起、页面切到 B 后才收到 401 的回归。

## 2026-12-09 PR #75 会话与缓存完整性加固

- 登录和退出通过 `BroadcastChannel` 通知其他标签页整页刷新、重新执行鉴权，避免共享 Cookie 换号后旧页面继续接收新账号的 200 响应并写入旧账号缓存。商品库与本地商品列表在 `storageScope` 变化时立即清理旧账号展示，并作废列表、facets、工作区状态等旧请求后再加载新上下文。
- 401 跳转改用当前路由的 `fullPath` 和 `router.resolve()` 生成登录地址，普通入口与 `/office` 子路径均只拼一次 base，重新登录保留原路由。
- 普通搜索、清空条件、翻页及本地商品查询在发起时立即作废旧列表快照；恢复缓存后的静默回源仍保留旧画面。facets 增加按账号、本地/公共范围和关键词生成的指纹，只与相同查询的完整列表缓存一起保存，避免新列表拼入旧关键词分类。
- 选品关键词提交期间暂停重复 watcher，等 URL 同步后只发起一次列表和 facets 查询。

验证：普通入口与 `NUXT_APP_BASE_URL=/office/` 生产构建通过；普通入口 `e2e:workflows`、`e2e:product-filters`、`e2e:catalog-selection`、`e2e:auth-session` 通过，子路径 `e2e:auth-session` 通过。新增回归覆盖请求未返回就离开、facets 迟到、选品搜索请求次数、401 回跳、跨标签页换账号和退出。浏览器用例全部拦截 API；未执行真实后端、真实双标签会话或业务数据联调。

## 2026-12-10 PR #75 main 合并与推荐模式兼容

合并 `upstream/main@20d42212`，解决 `docs/status.md`、`useCatalogSelection.ts`、商品库页面和选品回归四处冲突。保留 main 的两库桌型搜索、规格推荐、浏览/推荐详情返回与空候选行为，同时保留本 PR 的缓存恢复、账号隔离和单次选品搜索请求。选品缓存指纹增加 `catalogMode`，避免同一组家具在推荐与普通浏览之间恢复错快照；URL 已进入推荐模式时普通列表 watcher 不再抢先请求，账号切换也会作废旧推荐请求。

验证：`pnpm build` 通过；使用本机 Edge 执行 `e2e:catalog-selection`、`e2e:catalog-floor-race`、`e2e:product-filters`、`e2e:auth-session`、`e2e:workflows` 均通过，全部拦截 API。选品脚本补充推荐异步结果等待，避免在加载提示出现时提前断言候选数量。本轮未重复运行 main 的 Java 全量测试，未执行真实后端联调。

## 2026-12-10 PR #75 身份复核失败缓存清理

商品详情返回列表时，页面先恢复缓存再静默回源。旧实现遇到列表 401、`/api/auth/me` 又暂时返回 503 时，会话复核保留当前账号，但商品页的 silent 异常分支直接返回，导致旧商品与缓存继续显示且没有错误态。现在当前请求收到 401 会删除对应缓存，清空商品、统计和录入权限，并提示“登录状态暂时无法确认，请刷新重试或重新登录”。`isCurrent()` 仍先核对请求序号、账号上下文和查询指纹，旧账号或旧查询的迟到 401 不会清理新页面。

`e2e:auth-session` 补齐 `/api/v1/office/homepage` 的完整快照和商品详情响应，新增“列表缓存 → 商品详情 → 返回 → 回源 401 → 身份复核 503”场景，断言旧商品消失、错误提示可见且不误跳登录页；原 401 回跳、跨标签页换账号和退出场景保留。

验证：普通入口及 `NUXT_APP_BASE_URL=/office/` 生产构建通过；`e2e:auth-session` 在 `http://localhost:3021` 和 `http://localhost:3022/office` 均通过；`e2e:product-filters`（含旧会话迟到 401 不影响账号 B）及 `e2e:workflows` 通过。浏览器使用本机 Edge，全部拦截 API；真实后端会话联调未执行。

## 2026-12-10 PR #75 会话恢复、收藏隔离与筛选竞态收尾

账号切换现在同时作废旧账号的个人/项目收藏 ID 请求和状态版本，清空收藏集合、侧栏条目及取消收藏上下文。新账号的收藏响应尚未返回时不保留旧标记，旧账号迟到响应不能写回新页面；取消收藏请求同样核对会话代次。会话脚本增加 A/B 同页切换、A 的迟到响应和 B 的 pending 响应场景。

高级筛选统一由 `changeFilters()` 同步页码、选品 URL 和候选条件，等待 watcher 刷新后返回真实列表请求 Promise，非第一页不再提前结束“应用中…”。同步保护改为可嵌套计数，应用和重置操作核对会话及操作代次；选品关键词在 URL 同步期间忽略重复提交，避免重复列表请求。回归覆盖第二页应用筛选时响应延迟、忙碌状态持续和第一页仅请求一次，以及连续两次 Enter 仅发出一次选品搜索。

`/api/auth/me` 仅在明确 401 时清除会话，网络错误、5xx 和临时异常响应保留已有用户。跨标签页会话通知在 BroadcastChannel 缺失或构造失败时降级为不含身份信息的 localStorage 标记和 storage 事件；监听 persisted `pageshow`，从 bfcache 恢复时整页重新加载以重新鉴权。普通导航鉴权 503、跨标签页换号/退出和 `/office` 下重新登录不重复 base 的既有场景均保留。

验证：普通生产构建通过，使用本机 Edge 和 mock API 执行 `e2e:auth-session`、禁用 BroadcastChannel 的同脚本、`e2e:product-filters`、`e2e:catalog-selection`、`e2e:catalog-floor-race`、`e2e:workflows` 均通过。`NUXT_APP_BASE_URL=/office/` 构建后，完整会话脚本在正常通道及 storage 降级下也均通过；最后已恢复普通生产构建。pageshow 用 `PageTransitionEvent` 合成事件验证，未冒称真实 bfcache 导航验收；真实后端会话和真实双标签业务联调未执行，本轮未修改后端，因此未重跑 Java 全量测试。

## 2026-12-11 PR #75 同账号草稿保护与列表401即时失效

跨标签页通知不再直接整页刷新。收到 BroadcastChannel 或 storage 的无身份信息事件后，页面先调用 `/api/auth/me`，并核对通知前的用户 ID、角色、工作区类型和会话代次；同账号且权限上下文不变时保留新增商品等未保存表单，换账号、退出、权限上下文变化或身份暂时无法确认时仍刷新隔离。连续通知通过操作代次忽略过期结果，persisted `pageshow` 继续强制重新鉴权。普通路由 `me()` 的既有行为不变：只有明确 401 清会话，临时 5xx/网络错误保留已知用户。

商品列表 401 原需等待 `reconcileUnauthorized()` 完成才进入页面 catch，导致身份复核延迟期间仍展示旧缓存。现在通用请求提供可选 401 通知，仅商品浏览接口传入回调；HTTP 401 和业务码 401 都在复核前触发。商品页复用 `isCurrent()` 核对请求序号、会话代次和查询指纹后，立即删除对应缓存、清空商品与统计、结束加载态并显示“正在确认登录状态”。复核后的原 401 复用同一失效函数更新最终提示；旧请求、旧查询、旧账号和已卸载页面的迟到响应仍不得清理新页面。

会话回归新增本地商品新增表单：A 填写名称后，B 用同账号登录，断言 A 的页面标记与输入值都保留。列表场景人为挂起身份复核，在释放 503 前先断言旧商品已消失且等待提示可见，再验证最终提示、不误跳登录和重试恢复。既有换账号、退出、明确 401、普通导航 503、迟到响应和 persisted `pageshow` 场景全部保留。

验证：普通生产构建及 `MSYS_NO_PATHCONV=1 NUXT_APP_BASE_URL=/office/` 构建通过；使用本机 Edge 和 mock API，普通与 `/office` 下分别执行正常 BroadcastChannel 和禁用后的 storage 降级会话回归，四轮均通过。`e2e:product-filters`、`e2e:catalog-selection`、`e2e:catalog-floor-race`、`e2e:workflows` 也通过，最后恢复普通生产构建。Git Bash 会把环境变量中的 `/office/` 转成 Windows 路径并造成双 base，因此子路径构建需显式设置 `MSYS_NO_PATHCONV=1`。真实后端双标签联调与真实 bfcache 导航仍未验收，本轮未修改后端，未重跑 Java 全量测试。

## 2026-12-14 PR 75 合并复核

- 收到跨标签页会话变更后，当前页面立即暂停发送业务写入；身份核对为同账号且权限上下文一致时保留未保存表单。通用业务请求携带当前页面的账号 ID，服务端会话不一致时拒绝进入业务处理。
- 本地商品列表静默刷新一旦收到有效的 401，立即清理旧列表、计数和录入权限。身份核对完成后再决定提示或登录跳转。编辑或导入取消回列表时恢复原关键词、上下架筛选和页码，写权限以当前接口返回为准。
- 失效的选品目标回退到普通商品浏览，并提供返回产品选型的入口。推荐模式下直接打开「全部筛选」也会加载筛选项。

前端根路径和 `/office/` 生产构建通过，Java 全量 762 项、0 失败、0 错误、78 跳过。会话、商品筛选、选品、切楼层、款式推荐、空间复核竞态、主工作流和模拟冒烟通过；`/office/` 会话专项覆盖 BroadcastChannel 及 storage 降级。新增模拟回归覆盖同账号核对时暂停保存、HTTP 与业务 401 即时隐藏本地旧列表、编辑或导入返回、选品位置及楼层失效、画布获取失败、直接打开高级筛选及重试。`e2e:product-scheme` 在合并候选和主分支基线 `c90d719f` 均于第 473 行的空间模板 ID 轮换断言失败。真实账号、商品服务联调与部署未执行。
