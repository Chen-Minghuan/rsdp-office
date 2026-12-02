# CAT-017 Office 本地商品普通关键词搜索

Office 本地商品参与普通商品库浏览时，名称和型号不再只做连续包含匹配，改为「规范化 → 精确/前缀优先 → 连续包含召回 → pg_trgm 容错 → 稳定相关度排序」。公共 RSDP 商品继续使用原搜索并接收原始关键词；本地商品管理列表复用相同的规范化与容错召回但保持更新时间排序，智能搜款、款式推荐和向量搜款入口不变。

## 范围

- 只改 `GET /api/v1/products/browse` 中普通搜索的本地商品分支，不涉及 `scope=local` 智能搜款。
- `/products/local` 管理列表自 2026-12-02 与联想词共用名称、型号和编码的匹配规则，保持 `updated_at desc, product_id`；搜索仍为回车/按钮触发，翻页、重试和空结果提示使用已提交关键词。
- 原计划不做推荐词；2026-12-01 按用户要求补充本地商品联想词。仍不做品牌/人工别名字段、热门搜索词、公共商品联想、商品搜索副本、同步任务、Elasticsearch、跨来源统一评分或前端评分字段。
- 公共商品仍按 RSDP 原搜索、可见性开关和现有过滤返回；本地容错条件不会应用到公共候选。

## 实现

### 迁移与索引

新增 `backend/src/main/resources/db/migrations/20261201_office_local_product_trgm.sql`，由 `SchemaInitializer` 排在 `20261124_office_local_products.sql` 之后执行：

- `create extension if not exists pg_trgm schema public`。
- `office_local_search_normalize(text)`：NFKC、转小写、清理空白与常见分隔符；标记 `immutable`、`parallel safe`，查询与索引复用同一表达式。
- 在 `office_product.name`、`factory_model` 的规范化表达式上建立 GIN trigram 索引，不新增搜索副本或回填任务。
- 索引操作类、`similarity` 与 `%` 显式限定 `public`，避免 `currentSchema` 连接（独立 schema 测试或按 schema 部署）的 `search_path` 不含 `public` 时启动失败。扩展或索引创建失败会让启动迁移明确失败，不静默降级。

### 查询入口

`LocalCatalogReader` 新增 `browseCounts()` / `browseRows()`，仅供普通商品库使用；管理列表的 `rows()` 自 2026-12-02 复用 `BROWSE_MATCH` 但保留 `updated_at desc, product_id`，`counts()`、`rankImages()`、`scoreCandidates()` 继续服务原有统计和 CAT-015 智能搜款降级。

- 空关键词维持原有 `updated_at desc, product_id`。
- 非空关键词分层：编码/型号/分类精确（50）→ 名称精确（45）→ 编码/型号/名称/分类前缀（40）→ 名称/型号连续包含（30）→ trigram 相似（20）。
- 并列依次按相似度、`updated_at desc`、`product_id` 打破。
- 前缀使用 `starts_with()`，用户输入的 `%` 不会被当作 LIKE 通配符。
- 规范化后少于两个字符不启用 trigram 扩散。
- 计数与行查询共用完全相同的 workspace、分类、颜色和召回条件。

`ProductCatalogBrowseService` 只在普通本地参与分支改用新入口；传给 RSDP 的仍是原始 stripped 关键词，交错合并规则、分类/颜色筛选、本地分类、关库降级和智能搜索行为不变。

### 本地联想词与显式搜索

- 新增 `GET /api/v1/products/browse/suggestions?search=&category=&color=&limit=`，只读当前工作区本地商品，来源为名称、厂内型号和厂内编码，按精确 → 前缀 → 连续包含 → trigram 相似排序，同层优先更短标签、再按更新时间和标签稳定排序，默认 8 条、最多 20 条。
- 联想词与普通搜索使用同一规范化函数和 `public` 扩展限定；分类/颜色条件与列表一致，`shared:` 分类直接返回空，公共商品不参与本地联想。
- 前端 `/products` 和 `/products/local` 搜索框改为回车或「搜索」按钮触发，不再输入即刷新；输入防抖 180ms 请求联想词，支持上下键、回车选择、Esc 关闭。搜索框平时为中性边框，聚焦时边框切换为主题色；下拉框使用同色边框、阴影和行分隔，匹配到的查询片段加粗高亮，底部提示键盘操作；联想词加载后，如果某条标签包含输入（如 `cy46` → `MJ-CY46`），默认高亮该条，回车优先采用它，否则回车按原始输入搜索。`/products` 的联想词仅在没有高级筛选时展示，选中后按普通关键词搜索。
- 演示/兼容用前端 mock 只返回简单标签匹配，不实现 trigram 算法；搜索质量由真实 PostgreSQL 专项验证。

### 联想词选中关闭

`/products` 和 `/products/local` 选中联想词时会给搜索框重新赋值。原异步输入监听在提交关闭下拉后又安排一次联想请求，导致列表重新展开；两处监听改为同步调度，使随后的提交重置能取消这次调度。2026-12-01 新增两处点选后关闭断言，修复前普通商品库断言稳定失败，修复后 `e2e:workflows`、前端构建和 `e2e:product-filters` 通过；浏览器回归使用既有 3000 端口开发服务并拦截 API，未做真实业务目录验收。

### 阈值依据

召回按规范化后的词长分级，避免短名一两个错字被固定阈值挡住：

- 2-3 字：0.3（3 字一处错字相似度约 0.333，仍可召回）。
- 4-6 字：0.1（4 字两处错字相似度约 0.111，原 0.3 无法召回）。
- 7 字以上：0.3，并保留可索引的 `%` 判定。

| 样例 | 相似度 | 结果 |
| --- | --- | --- |
| 会议桌 / 会议桌 | 1.0 | 精确层 |
| 会议桌 / 会议棹（3 字一处错字） | 0.333 | trigram 层召回 |
| 汉思单槁 / 汉斯单椅（4 字两处错字） | 0.111 | 4-6 字层召回 |
| 会议桌 / 会务（只共用一个字） | 0.167 | 3 字保持 0.3，不召回 |
| 餐椅 / 餐倚（2 字一处错字） | 0.2 | 2 字保持 0.3，不扩散 |
| 椅 / 办公椅（单字） | 0 | 只走连续包含，不扩散 |

`LocalCatalogReaderPostgresTest` 固定了上述边界。短词放宽会增加少量低相关候选，但精确、前缀和连续包含仍排在 trigram 之前；长词继续使用 0.3 和 GIN 索引。本期未改写 `pg_trgm.similarity_threshold` 会话或数据库配置。

## 部署前置

- 数据库账号需能在 `public` 创建 `pg_trgm` 扩展（PostgreSQL 13+ 的受信任扩展通常只需库级 CREATE 权限），或由 DBA 预先安装到 `public`。
- 若库中已有安装在其他 schema 的同名扩展，迁移会因 `public.gin_trgm_ops` 不存在而失败；需先调整扩展 schema 再启动，不能把未生效的索引当作优化成功。
- 迁移在启动时同步建索引；本地商品按工作区上限 5000 件，启动期建索引可接受。扩展或索引失败会阻止启动并保留原始异常。

## 验证

日期 2026-12-01，本机。

| 项目 | 结果 |
| --- | --- |
| 定向 Java | `LocalCatalogReaderPostgresTest` 13 项、`ProductCatalogBrowseServiceTest` 21 项、`LocalProductWorkbookTest` 14 项、`OfficeStyleRankingServiceTest` 4 项，共 52 项，0 失败、0 错误。 |
| 真实 PostgreSQL | 使用临时 `pgvector/pgvector:pg16` 实例，`RSDP_TEST_POSTGRES_URL` 指向临时库。新专项实际执行 13 项：扩展/表达式索引、删除扩展与索引后重放、fresh 表与存量表、精确/前缀/包含/错字顺序、全半角大小写空白、单字边界、4 字两处错字召回、百分号字面量、稳定并列、工作区隔离、分类颜色、count/rows 分页一致、旧入口契约不变，以及联想词的精确/前缀/包含/错字、工作区/分类/颜色/去重/数量上限。其余 Postgres 门控测试同时实际执行通过。 |
| 全量 Java | `mvn -f backend/pom.xml clean test` 577 项，0 失败、0 错误、7 跳过；跳过项为与本任务无关的 `ProjectProfileRemovalDatabaseTest`、`LegacyStorageMigrationTest`。未配置 `RSDP_TEST_POSTGRES_URL` 时新专项会跳过，不计为数据库验收。 |
| 前端 | `npm run build` 通过（系统无全局 pnpm，使用等价 npm 脚本）；前端 dev server 上 `e2e:product-filters`、`e2e:workflows` 通过，后者覆盖本地联想词下拉选择、回车搜索和清空后重新搜索。两者均拦截 API，只证明接口和页面兼容。 |
| 差异检查 | `git diff --check` 通过，改动只包含 Office 本任务文件。 |

未执行：真实业务目录验收、生产部署、未配置的统一 CI。

## 限制

- 当前本地商品表没有独立品牌或人工别名字段；商品名称中的品牌文字仍随名称检索，品牌/别名维护需另立数据契约。
- 公共商品新增仍按原规则可见，只是不获得本地容错能力。
- 前端 mock 仍是简单匹配，不证明 trigram 搜索质量。
- 联想词只覆盖本地商品名称、型号和编码；公共商品、热门搜索词、品牌/别名不参与本地联想。
- 召回阈值按词长分级：2-3 字 0.3、4-6 字 0.1、7 字以上 0.3；短词放宽会增加少量低相关候选，但排序仍低于精确、前缀和连续包含。

## 2026-12-01 联想词点击穿透修复

- 原因：联想项在 `mousedown` 时立即选择并关闭下拉，随后的 `mouseup/click` 落到下方第一个商品卡，导致选了 `MJ-CY55` 却打开商品 `MJ-BY03` 的详情。
- 修复：`mousedown` 只阻止默认焦点切换，选择改到 `click` 并阻止冒泡；下拉在点击完成后才关闭。
- 回归：`e2e-workflows` 的联想词场景改用 `page.mouse.click` 真实坐标点击，断言仍停留在 `/products` 且目标商品可见。

## 2026-12-01 搜索只在显式提交时刷新

- 原因：`/products` 与 `/products/local` 的输入监听带 180ms 防抖，键盘停下来就写回已提交关键词并重载列表；用户还没输完就看到列表和骨架屏刷新。
- 修复：删除两处防抖写回，输入只调度联想词；`submittedSearch` 只由表单提交（回车）和「搜索」按钮更新，联想词选择与按钮走同一提交函数。清空关键词仍需回车或按钮，不再自动恢复全部商品。
- 回归：`e2e-product-filters` 逐字输入「职」「员」并在每次输入后等待 400ms（超过原防抖），断言商品列表与筛选基数请求数都不变；`e2e-workflows` 分两段输入「本地」「样品」，断言本地商品列表请求数不变，点选联想词后只增加一次。
- 界面副作用：输入过程中筛选分类/颜色保持不变，不再因列表重载被清空。
- 验证：前端 dev server 上重跑 `e2e:product-filters`、`e2e:workflows` 通过，新增断言实际执行；两者拦截 API，只证明前端不再自动刷新，不代表真实目录搜索质量。前端源码自上次 `npm run build` 通过后未再改动，本次未重跑构建。

## 2026-12-02 评审修复：联想词生命周期、IME 与管理页一致性

- 输入变化或失焦时同时取消防抖、递增请求序号、清空旧标签及高亮并关闭下拉；旧响应即使随后到达也不能重新打开列表或被回车采用。IME 组字期间的 Enter 在两个搜索框均直接放行，非组字回车才阻止默认行为并显式提交。
- `/products/local` 新增已提交关键词快照，只有回车、搜索按钮或点选联想词时更新；翻页、失败重试、保存后的列表刷新和空结果提示不再读取未提交草稿。
- 管理列表 `rows()` 复用 `BROWSE_MATCH`，与联想词一致覆盖名称、厂内型号和厂内编码及相同的规范化/容错召回，但继续按 `updated_at desc, product_id` 排序。普通商品库相关度排序、公共 RSDP 搜索、智能搜款降级和数据库迁移未改。
- 回归覆盖新输入立即回车、延迟响应时失焦、两个页面的 `KeyboardEvent(isComposing=true)`、草稿状态下翻页和自动/手动重试，以及厂内编码与 `MJ-CY12` 型号联想词点选。

| 验证 | 实际结果 |
| --- | --- |
| 真实 PostgreSQL | 独立临时 `pgvector/pgvector:pg16` 容器执行 `LocalCatalogReaderPostgresTest` 14 项，0 失败、0 错误、0 跳过；新增管理页召回一致和编码/型号点选用例，结束后容器已删除。 |
| Java 全量 | `mvn -f backend/pom.xml test` 共 578 项，0 失败、0 错误、28 跳过；未提供数据库环境变量的门控测试不计为真实数据库验收，上述 14 项另行实际执行。 |
| 前端 | `corepack pnpm --dir frontend build` 通过；`e2e:workflows`、`e2e:product-filters`、`e2e:catalog-selection`、`MOCK_API=1 e2e:smoke` 通过，均使用模拟 API。IME 使用合成事件，未做操作系统输入法人工验收。 |

未执行真实业务目录验收、生产部署及未配置的统一 CI。

## 2026-12-02 PR #44 合并与扩展部署

- 合并 PR #44 的 `e13d9dc9`，保留主分支已有的尺寸弹窗修复；`test` 通过正常合并同步并保留原有部署配置和分支改动。
- 本机 Office 数据库 `office`、测试站 Office 数据库 `office_test` 均已实际安装 `public.pg_trgm` 1.6，并执行本任务迁移。两个 GIN 表达式索引均为 valid/ready，`ＭＴ－１２００` 规范化为 `mt1200`，短中文错字相似度查询通过。
- 两端执行前均完成自定义格式数据库备份并验证可列出内容。本机备份为忽略入库的 `output/pr44-search-deploy/office-before-trgm-20261202-151427.dump`；测试站为 `/opt/rsdp-office-test/backups/office-test-before-trgm-20261202-151429.dump`。迁移只增加扩展、函数和索引，不改写商品与项目业务行。
- 本机 Java 已从独立运行 JAR 更新，保留原仓库工作目录、配置及上传路径，健康检查为 `UP`。使用现有工作区账号验证真实商品：全角型号的商品库搜索、联想词与本地管理列表均命中原商品；验证会话随后退出。记录位于忽略入库的 `output/pr44-search-deploy/`。测试站扩展及索引已就绪，应用发布由 `test` 分支 Jenkins 自动执行，发布结果以对应构建记录为准。
- 合并候选执行 `mvn -f backend/pom.xml test package`：612 项，0 失败、0 错误、41 跳过；未配置数据库环境变量的门控测试不计入真实数据库验收。主分支和 `test` 候选前端构建、`e2e:workflows`、`e2e:product-filters`、`e2e:catalog-selection`、`MOCK_API=1 e2e:smoke` 均通过，浏览器回归使用模拟 API。
