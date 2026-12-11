# TENANT-009 专职数据录入员、规格双价与项目计价

2026-12-11 · 已实现并通过本地验证 · 基线 `6428a6f4` · [账号与权限](../office-database-roles.md) · [监管授权](TENANT-008-dealer-oversight.md)

## 使用入口和权限

| 身份 | 入口和权限 | 价格范围 |
| --- | --- | --- |
| 系统管理员 | 「用户管理」的「数据录入员」选择商品来源工作区，开通专职账号 | 无权代经销商调价。财务监管仍按各区授权只读查看已确认报价摘要 |
| 专职数据录入员 | 登录进入「本地商品」，可手工录入、编辑或导入 Excel。不能参加小组、项目或报价 | 可分别维护每个规格的出厂价和售价 |
| 经销商主号 | 「工作区账号」设置本区系数。「项目概览」设置单个项目系数。报价页试算、确认和导出 | 可管理两级系数，试算由服务端核算出厂价和项目单价 |
| 项目负责人 | 在本人负责且可查看的「项目概览」设置项目系数或恢复跟随 | 可见本区下限、项目设置及生效值。单独担任组长不授予定价权 |
| 项目协作者 | 按项目授权查看项目、预算和已确认报价 | 只见项目单价及金额，隐藏出厂价和系数 |
| 厂家业务员 | 既要获管理员分配给本区，也要被加入项目并有查看权 | 项目中仅返回该楼层已选规格的出厂价，无经销区项目价、系数、预算和报价权限 |

商品库独立展示售价。主号及获授 `product_entry_enabled` 的员工可维护商品资料，不能修改售价、出厂价或清空价格。旧账号保持原身份。系统管理员选择经销区开通录入员时，该账号维护经销商共享库，新商品计入来源区。选择工厂时，该账号仅维护该厂独立库。工作区仍关联专职账号时不能直接切换类型，以免改变可维护的商品范围。

## 计价规则

1. 经销区系数同时作为默认值和最低值。本次为新旧经销区选定初值 **1.20**，主号可按实际业务修改。系数大于 0、最大 100，最多四位小数。项目未设置时跟随所属经销区，单独设置时不得低于本区下限。
2. 提高本区系数时，低于新下限的项目自动清除单独设置，等于或高于新下限的项目保留原设置。以后降低下限不会恢复已清除的旧值。
3. 按规格逐件计算 `项目单价 = 四舍五入到分(出厂价 × 生效系数)`，再乘数量。例中售价 1,200 元、出厂价 200.02 元、系数 1.60，项目单价为 320.03 元，两件小计 640.06 元。更换项目时重新查所属区，同一个共享规格可有不同项目价。
4. 缺出厂价或计算后舍入为零时，商品可保留在方案中，预算提示待补，正式确认报价与草稿导出被拦截。不能以商品库售价、画布快照旧价或手填单价替代。存量商品需要录入员补齐出厂价。
5. 已确认报价保留当时的成交价、出厂价与计价参数。普通报价回读和对外导出隐藏成本及系数。调价不改写历史报价，也不单独使已确认的空间方案或效果图失效。

## 数据与接口

[启动迁移](../../backend/src/main/resources/db/migrations/20261211_dealer_pricing.sql) 在现有表上增加约束和字段，不新建价格表。空库迁移后为 45 张普通表。

| 数据表 | 约定 |
| --- | --- |
| `office_user` | 专职账号的 `role` 和 `source` 均为 `DATA_ENTRY`，有商品录入权限和来源工作区，无系统管理员标记，不占用主号名额 |
| `office_product_variant` | 保留 `reference_price` 作为售价，新增可空 `factory_price numeric(12,2)`。不以旧参考价回填出厂价 |
| `office_workspace` | `pricing_coefficient numeric(7,4)` 为本区系数。仅经销商工作区启用 |
| `office_design_project` | `pricing_coefficient` 可空。两级设置各有 `pricing_version` 作并发校验 |
| `office_quotation`、`office_quotation_line` | 沿用原计价参数与行项目快照，保留历史版本 |

接口前缀为 `/api/v1/office`。权限按已登录账号、实际归属和项目成员关系核对。

| 请求 | 内容 |
| --- | --- |
| `POST /admin/data-entry-users` | 系统管理员提交 `workspaceId`、`username`、`displayName`、`password` |
| `POST /local-products` | 规格使用 `referencePrice`、`factoryPrice`。编辑时省略或传空保持原价，明确传 `clearReferencePrice` 或 `clearFactoryPrice` 才清空对应值。普通账号的越权改价请求被拒绝 |
| `GET /workspace/pricing`、`PUT /workspace/pricing` | 主号读取或提交本区 `workspaceId`、`coefficient` 和 `version` |
| `GET /projects/{projectId}/pricing`、`PUT /projects/{projectId}/pricing` | 读出本区、项目和生效系数。保存提交 `projectId`、`projectCoefficient`、`workspaceVersion` 和 `version`。显式传 `projectCoefficient: null` 恢复跟随 |
| `GET /products?floorId=…` | 已核验楼层的商品用 `projectPriced` 表示项目口径，`price` 随身份返回。省略楼层时返回目录售价 |
| `GET /projects/{projectId}/quotation/preview` | 认证下的经销区项目返回 `managedPricing=true`，忽略客户端自选计价方式。提交确认或草稿导出时重算并拒绝不匹配的系数、模式和单价 |

[定价服务](../../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficePricingService.java) 写入时按顺序锁定工作区及相关项目，复核成员身份和版本。冲突返回业务码 409。实际修改写入 `WORKSPACE_PRICING_UPDATED`、`PROJECT_PRICING_UPDATED` 审计。报价确认时锁定本地商品写入范围、工作区和项目，按当前数据重算。

专职账号的标准模板、供应商原表预览和手工录入均支持双价，旧模板的参考价映射为售价。重复价格列须先核对。同一列不能同时指定为售价和出厂价。向 RSDP 提交审核的商品快照不传出厂价，Office 同步不接收外部出厂价或清价指令。

公共商品仍受目录权限和上游 RSKU 报价权限约束。未选中的公共推荐款可暂示待核价，选中后核对规格出厂价。未配置、无授权或无有效报价时保留缺价。未归属经销区的旧项目、工厂存量项目及关闭认证的开发模式沿用原报价规则。

## 本地验证

- 在隔离 PostgreSQL 16 上使用 `RSDP_TEST_POSTGRES_URL` 和 `RSDP_TEST_DATABASE_URL` 执行 `mvn -f backend/pom.xml package`。791 项通过，0 失败、0 错误、0 跳过。包括迁移、身份隔离、导入和同步、系数下限与并发、报价及快照。
- `frontend/` 执行 `pnpm build` 通过。17 个模拟 API 的浏览器脚本通过，包含 `pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 及新增的录入员、系数、报价和公共规格缺尺寸回归。
- 启用登录认证的 Java 服务和单独的 PostgreSQL 测试库完成 10 个账号、118 次 HTTP 请求，覆盖两区一厂、录入员商品范围、跨区读写拒绝、厂家业务员加入及撤权、系数下限、版本冲突、调价、报价防篡改。另以手工测试空间完成空间复核、方案确认、报价确认与重复提交校验。
- Chrome 使用 4 个真实会话，验证主号调整经销区系数、负责人设置项目系数、协作者仅见结果、录入员更新双价及项目路由拦截。出厂价改为 210 元、系数改为 1.75 后，两件试算变为 735 元。核对历史报价接口和实际下载的 Excel，原成交金额仍为 640.06 元，文件无成本及系数。
- 本地验证未连接真实 RSDP 公共报价服务，未执行生产数据迁移、部署或客户业务验收。
