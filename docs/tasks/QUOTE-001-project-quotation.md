# QUOTE-001 项目报价（试算与确认落库）

状态：已实现待验收（临时 PostgreSQL 上的迁移、确认、回显和导出已验证，真实经销商主号的端到端流程待验收）

## 2026-12-02 PR #37 合并修复

- 用当前有效的楼层方案核对草稿。即使旧草稿与历史报价一致，方案失效或换版时仍提示重新试算。正式确认在事务中复核，已保存的历史报价仍可按 ID 下载。
- 恢复独立「下载草稿」，组合操作和下载重试按报价 ID 导出。毛利率报价的成交单价和费用各自四舍五入到角，再计算合计。历史报价保留已保存的小数金额。
- 家具尺寸超界的修正建议显示在画布的现有尺寸弹窗内，越界修改不能写回原尺寸。
- Java 全量 642 项，601 通过、41 跳过。前端构建、报价、清单、单空间、工作流和冒烟模拟回归通过。无鉴权开发模式用模拟 API 验证毛利率页面和草稿金额到角。临时 PostgreSQL 专项验证了方案来源回读和楼层事务锁。真实工作区的报价业务验收待执行。

## 2026-12-02 快照导出与系数精度统一

- 「确认并下载 Excel」改为按确认返回的 `quotationId` 走 `GET /quotation/{quotationId}/export` 导出已保存快照，不再把草稿重新 POST 实时重算；确认成功后商品调价或下架不影响下载，SUPERSEDED 历史版本同样可导出。已确认草稿按核对返回的 `quotationId` 下载。
- 系数/毛利率精度统一：`QuotationPricing.normalize` 在范围校验后按 `numeric(12,4)` 口径 `setScale(4, HALF_UP)` 规范化，试算、落库和重复确认匹配共用该汇聚点；前端 COEFFICIENT 系数同样按 4 位小数取值。1.23456 这类输入落库回读（1.2346）后重复确认仍返回原报价 ID 与版本号。
- 修正展示价用例期望值：`officePriceConfirmationHidesCostBasisOnInitialAndRepeatedResponses` 的 `expectedDisplayPrice` 由 1280.00 改为 1600.00（1280 × 1.25），与服务端重算口径一致。
- 验证：新增回归 `preciseCoefficientSurvivesPersistedScaleOnRepeatConfirm`（模拟 numeric(12,4) 回读）与 `matchesPreciseCoefficientAfterPersistedScale`/`pricingNormalizesToPersistedScale`；`pnpm e2e:quotes` 改为断言导出请求携带报价 ID。真实 Office 数据库回读及业务链路验收未执行。

## 2026-12-01 确认并下载 Excel

- 报价预览移除右上角独立下载入口，右下角依次保留「确认」「确认并下载 Excel」「取消」。组合入口在确认成功后调用原导出逻辑，二者沿用同一冻结载荷；已确认草稿的组合按钮改显示「下载 Excel」，点击只下载，不重复确认。
- 确认成功但导出失败时保留弹窗、冻结草稿和已确认版本信息，可仅重试下载；原单独确认不触发导出。
- 验证：`pnpm build`、`pnpm e2e:quotes`、`pnpm e2e:workflows` 通过。UI 使用本机 Chrome 并拦截全部 API，覆盖请求顺序、共同载荷、确认失败不导出、导出失败仅重试下载、已确认直接下载和 390px 窄屏；未执行真实 Office 数据库及业务链路验收。

## 背景与范围

经销商主号需要按项目查看并确认报价，口径为《项目报价规则》：

- 成交价 = 出厂价 × 系数，或 出厂价 ÷ (1 − 毛利率)
- 入口在左侧导航「经销商工作区」组内、`工作区账号` 之上，名为「商品报价」
- 经销商主号负责试算、确认及编辑稿导出。项目成员可以由主号授予已确认报价的查看、毛利查看和导出权限。

已实现：只读试算、页内手填（数量/成交单价）、可增删的多项费用、底部固定合计、确认前 Excel 风格预览与 `.xlsx` 下载、确认报价落库、最近一次确认回显。
未实现：底线拦截（主号最低系数/最低毛利、项目底线）、部门合并报价、费用项模板、上游变更后的失效联动。

## 数据模型

新库从 `db/schema.sql` 创建报价表。存量库在后端启动时运行 [20261119 迁移](../../backend/src/main/resources/db/migrations/20261119_simplify_project_quotation.sql)。

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `office_quotation` | `quotation_id`、`project_id`、`project_name`、`workspace_id`、`revision`、`status`、`pricing_mode`、`pricing_value`、`fees_json`、`total_amount`、`created_by`、`created_at`、`superseded_at` | 项目内版本唯一，每个项目最多一条 `CONFIRMED`，新确认把旧版置 `SUPERSEDED` |
| `office_quotation_line` | `quotation_id`、`line_no`、`floor_id/name`、`zone_id/name`、`product_id`、`rspu_id`、`product_name`、`variant`、`image_url`、`qty`、`factory_price`、`unit_price`、`issue` | `(quotation_id, line_no)` 为主键，`quotation_id` 外键级联删除 |

`project_name` 保存确认时的名称，项目改名后历史报价单仍显示当时名称。`fees_json` 只保存有顺序的 `[{name, amount}]` 费用列表，已确认总额保存在主表，商品快照保存在明细表。行小计、商品合计、行数和缺价行数从明细计算。响应中的 `serviceFee` 和 `logisticsFee` 从费用列表按同名费用求和，接口结构沿用原版。

迁移优先复制旧 `snapshot_json.fees`，包括显式空数组。没有费用数组的早期记录由旧服务费和物流搬运安装费两列恢复，随后删除重复字段。旧明细的排序编号直接作为行号，历史成交价和确认总额保持原值。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/office/projects/{projectId}/quotation/preview?mode=&value=` | 试算，不落库 |
| POST | `/api/v1/office/projects/{projectId}/quotation/confirm` | 确认报价：服务端重算并落库 |
| POST | `/api/v1/office/projects/{projectId}/quotation/confirmed-match` | 核对现行方案和已确认报价，来源失效或换版时返回 `proposalError` |
| POST | `/api/v1/office/projects/{projectId}/quotation/export` | 导出当前编辑稿：与确认共用重算，返回 `.xlsx`，不落库或生成版本 |
| GET | `/api/v1/office/projects/{projectId}/quotation/latest` | 当前已确认报价，无记录返回空 |
| GET | `/api/v1/office/projects/{projectId}/quotation/latest/export` | 导出当前已确认报价，按查看权限提供成本字段 |
| GET | `/api/v1/office/projects/{projectId}/quotation/{quotationId}/export` | 按报价 ID 导出已保存快照：只读落库数据，不重算、不核对当前价格，历史版本可导出 |

## 规则

- **权限**。试算、确认与编辑稿导出要求工作区主号。项目成员需要 `QUOTE_READ`，导出已确认报价还需要 `EXPORT_QUOTE`。成本和计价参数依赖 `MARGIN_READ`。见 [TENANT-004](TENANT-004-office-role-model.md)。
- **服务端重算**：`商品合计 = Σ(数量 × 成交单价)`、`合计 = 商品合计 + Σ(全部费用金额)`，不采用前端提交的合计值；导出与确认共用同一准备逻辑。
- **校验**：明细非空、≤2000 行；数量与金额不得为负；毛利率 `0 < m < 1`；系数 `0 < c ≤ 100`；计价参数规范化为四位小数后仍须在范围内。明细楼层必须属于该项目。费用最多 50 条，名称去首尾空格后必填且不超过 100 字，空名称的零金额行忽略。
- **价格固化**：`factory_price`、`unit_price`、商品名/规格/图片、楼层与空间名写入明细行，后续商品调价不影响历史报价单。
- **缺价行**：商品不可用或缺出厂价时写入 `issue`，`unit_price` 和响应的小计为空，该行不计入合计。
- **版本与审计**：确认事务锁定项目行后分配版本，旧版替代、新版及明细写入、`QUOTATION_CONFIRMED` 审计一并提交。
- **页面**：底部固定条汇总商品小计 + 全部费用；费用行可命名、添加和删除，默认保留服务费与物流搬运安装费。「确认报价」冻结当前草稿并打开 Excel 预览。「下载草稿」只导出编辑稿。组合入口先确认，再按对应报价 ID 下载；已确认草稿只下载。确认成功但导出失败时可仅重试下载。核对发现楼层方案失效或换版时禁用确认并提示重新试算。

## 数据来源（试算口径）

- **楼层**取自 `office_design_floor`；**空间与家具**取自该楼层最新 `office_canvas.objects_json`（`office_canvas.project_id` 实际承载楼层 ID）。
- **数量**优先 `office_cart`（同空间有清单行时以清单为准并合并同类数量），空间无清单行时按画布家具件数；未绑定商品的排版单元不计价。
- **出厂价**按 `rspuId` 调主项目商品详情取变体 `factoryPrice`（同一变体多条报价取最低），进程内缓存 120 秒。
- 金额统一使用 `BigDecimal` 和 `HALF_UP`。毛利率计价先将成交单价、费用各自取整到角，再按数量计算小计和总价；系数计价沿用到分。Excel 保留历史报价已保存的金额。

## 后端职责

| 组件 | 职责 |
| --- | --- |
| `ProjectQuotationService` | 统一校验项目访问，编排试算、导出准备、确认和回显，持有确认事务 |
| `ProjectQuotationPreviewBuilder` | 汇总楼层、空间、清单和画布家具，组装试算结果 |
| `ProjectQuotationDraftBuilder` | 校验并重算用户编辑稿，供导出和确认共用 |
| `QuotationPricing` | 以枚举策略封装系数和毛利率，统一金额精度 |
| `QuotationCatalog` | 匹配商品和变体出厂价，供试算和确认共用缓存 |
| `QuotationRecordAssembler` | 转换费用 JSON，组装报价响应和明细统计 |

试算使用空间 ID 和商品 ID 作为独立字段分组，空间 ID 含 `|` 时也能保留原值和名称。

## 验证

| 项 | 命令/方式 | 结果 |
| --- | --- | --- |
| Java 回归 | `mvn -f backend/pom.xml test` | 285 运行 / 0 失败 / 0 错误 / 3 跳过（含报价 7 个用例） |
| 前端构建 | `pnpm build`（frontend） | 通过，11.4s |
| 本轮 Java 回归 | `mvn -f backend/pom.xml test` | 288 运行 / 0 失败 / 0 错误 / 3 跳过（报价服务 9 例、工作簿 1 例） |
| 本轮前端构建 | `pnpm build`（frontend，经 Corepack） | 通过 |
| 本轮报价 UI | `pnpm e2e:quotes`（本机 Chrome，模拟 API） | 通过：多项费用增删与合计、居中预览、冻结载荷、下载、确认、取消、失败保留及 390px 窄屏；截图位于 `/tmp/rsdp-quotation/` |
| 本轮工作流 | `pnpm e2e:workflows`（本机 Chrome，模拟 API） | 通过 |
| 建表 | 临时实例 `8083` 启动后 `\d office_quotation` | 表与索引创建成功 |
| 确认落库 | `POST /quotation/confirm`（1 行 × 2，系数 1.25，费用 100+50） | 出厂价 194 → 单价 242.50 → 小计 485.00，合计 635.00，`revision=1` |
| 版本取代 | 再次确认 | `revision=2`，旧版 `SUPERSEDED`，仅一条 `CONFIRMED` |
| 回显 | `GET /quotation/latest` | 返回第 2 版与 1 条明细 |
| 审计 | `office_audit_log` | 2 条 `QUOTATION_CONFIRMED` |
| 权限 | 匿名 / 管理员会话 | 401 / `code=403 只有经销商主号可以查看项目报价` |

上表是 PR 原始验证记录，测试报价单与对应审计记录已清理。

2026-11-19 存储简化验证：Java 293 项、0 失败、3 跳过。前端构建、`e2e:quotes`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 通过，UI 使用模拟 API。临时 PostgreSQL 16 验证新建库和旧格式升级，旧固定费用、有序自定义费用、空费用列表及缺价明细都可回显。真实 Office 后端连接临时库和模拟商品主档，验证 Excel 响应、导出不落库、首次并发确认得到第 1 和第 2 版、最近报价回显。真实主号会话及连接真实商品主档的业务验收待执行，上游画布或清单变化后的 `STALE` 标记尚未实现。

同步远程 `main`（`3a01ca1`）后重跑 Java 297 项、0 失败、3 跳过。前端构建、报价专项、工作流和冒烟模拟 UI 回归均通过。

2026-11-19 报价服务拆分后，`mvn -f backend/pom.xml -Djava.awt.headless=true test` 运行 299 项、0 失败、3 跳过。新增用例覆盖试算、导出准备和确认共用计价规则及出厂价缓存，以及包含分隔符的空间 ID。新增用例首跑时测试夹具无法构造空手填单价，修正后全量重跑通过。实际 Office 后端使用临时 PostgreSQL 16 和模拟商品主档，验证毛利率试算、Excel 导出不落库、并发确认、缺价行回显，以及一条明细写入失败时整笔确认回滚，旧版和审计保持一致。本轮范围为 Java，沿用原接口和表结构，未重跑前端或真实主号业务验收。

## 未覆盖与下一步

- 底线拦截：主号最低系数/最低毛利、项目底线、改价与折扣留痕。
- 费用项：按楼层分摊、电梯与搬运楼层备注、税率。
- 部门合并报价与真实导出链路验收（现有 CSV 导出仍是方案清单口径）。
- 变更联动：空间/布局/商品变化后把有效报价置为 `STALE` 并提示重算。

## 2026-11-30 确认草稿匹配与弹窗版本

- 新增只读 `POST /api/v1/office/projects/{projectId}/quotation/confirmed-match`：后端只读取当前 `CONFIRMED` 主记录及其 `office_quotation_line`，并比对项目、计价参数、总额、有序费用与明细快照；查询读取失败时按未匹配返回。正式确认仍独立执行服务端校验。
- 修复报价预览弹窗永久停在核对状态：Vue `ref` 包装草稿造成原始对象与代理对象身份不等，异步结果被丢弃。现在以请求序号和项目 ID 保护响应；核对结束后匹配时显示版本/创建时间并禁用确认，未匹配或读取失败时恢复确认。
- 验证：`pnpm build` 通过；`pnpm e2e:quotes` 通过，全部 API 模拟；Java 专项 `ProjectQuotationServiceTest` + `ProjectQuotationMatcherTest` 共 40 项通过；`git diff --check` 通过。未运行真实 Office 数据库及经销商业务链路。

## 2026-12-01 Plan 来源参与确认草稿匹配

- 修复同一区域 Plan A/B 的商品、数量、价格和费用完全相同时，确认 A 后 B 仍被弹窗误判为已确认的问题。`confirmed-match` 除可见报价快照外，还比较当前冻结草稿与历史 `office_quotation.proposal_confirmations_json` 的方案确认 ID；来源不同或报价行来源缺失时返回未匹配，现有前端随即恢复确认按钮。
- 来源比较只覆盖报价行实际涉及的楼层，与正式确认的来源存储范围一致；试算映射中无报价行楼层的额外确认 ID 不影响匹配。正式确认仍在楼层锁内核验当前方案状态并独立分配版本，无新增字段或迁移。
- 验证：新增的 3 项服务回归在旧实现上运行有 2 项失败，复现来源不同及来源缺失被误判为匹配；修复后 `mvn -f backend/pom.xml test` 全量 583 项通过、0 失败、0 错误、14 项环境门控跳过。前端 `pnpm build`、`pnpm e2e:quotes` 和 `pnpm e2e:workflows` 通过；UI 均拦截 API，未执行真实 Office 数据库及 Plan A/B 业务链路验收。


## 2026-12-01 展示价重复确认响应修复

- 首次确认与重复命中已有报价统一通过 `assembleConfirmedResponse` 组装响应；Office 展示价模式下两条路径均清除 `pricingMode`、`pricingValue` 和行级 `factoryPrice`，数据库中的计价快照仍保留用于审计。
- 新增首次与重复确认组合回归，验证首次确认为第 1 版，重复响应复用原报价 ID、版本号和创建时间，不再写入报价主表、明细或审计，成交单价、小计和总额保持不变。
- 验证：新增用例在旧实现上因重复响应返回 `pricingMode=COEFFICIENT` 失败；修复后单方法通过，`ProjectQuotationServiceTest` 36 项通过，`mvn -f backend/pom.xml test` 全量 584 项通过、0 失败、0 错误、14 项环境门控跳过，`git diff --check` 通过。本轮未修改或运行前端，未执行真实 Office 数据库及业务链路验收。

## 2026-11-27 方案来源绑定

试算返回楼层方案确认 ID，最终确认必须携带同一映射，在共同楼层事务锁内核验后保存至 `office_quotation.proposal_confirmations_json`。旧草稿、来源缺失或方案重新确认后均需重新试算；历史记录默认空映射，已有金额不变。协议、迁移和验证见 [QUOTE-002](QUOTE-002-quotation-proposal-gate.md)。
