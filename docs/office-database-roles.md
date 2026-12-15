# Office 数据库账号与权限关系

核对日期：2026-12-11。本文对应当前工作区的代码与迁移，包含 Office 本地商品录入和 RSDP 审核接入。部署与验证进度见 [进度表](status.md)。

角色、主号名额和迁移规则见 [TENANT-004](tasks/TENANT-004-office-role-model.md)。

本次在空的 PostgreSQL 16 数据库中运行全部启动迁移后，`public` 下有 45 张普通表，包含空间识别、商品、首页和迁移记录。以往的本机表数见 [历史清理记录](tasks/DB-003-local-office-cleanup.md)。

## 账号、工作区和项目

| 业务身份 | 数据库存放 | 实际权限范围 |
| --- | --- | --- |
| Office 系统管理员 | `office_user.is_system_admin = true`，部分唯一索引限制最多一人 | 按工作区开设主号、修改工作区类型，维护主号、厂家业务员和数据录入员的账号。按经销区分配厂家业务员，并只读查看本地商品、导入批次及各经销区的人员、小组和项目进度。管理员可查看客户需求和楼层方案确认情况，不能查看报价、系数和毛利。 |
| 经销商主号 | `office_workspace.owner_user_id` 且工作区类型为 `DEALER` | 开通、停用、重置密码和删除本区普通员工账号。管理小组、组长、项目负责人、项目成员、项目权限及经销区系数。主号负责的项目跟随经销区，工作区中心不显示「项目系数」。 |
| 工厂主号 | 工作区类型为 `FACTORY` 的主号 | 保留本区已有项目和商品管理，不能新建项目或开通业务员。 |
| 经销商员工 | `office_user.workspace_id` 指向所属经销区 | 加入项目后按该项目身份行使权限。同一账号可在不同项目担任不同职责。 |
| 小组组长、组员 | `office_dealer_team.leader_user_id` 和 `office_dealer_team_member` | 每个小组一名组长，员工可以参加多个小组。组长仅代表小组内职责，不自动成为项目负责人。 |
| 项目负责人、项目协作者 | `office_project_member.role` 和 `permission_flags` | 有查看权的内部成员能添加成员，负责人还能移除成员。员工负责人可设置本人负责项目的系数。在本经销区有查看权的负责人可在本区新建项目，由本人担任负责人。具体操作见 [项目权限矩阵](tasks/TENANT-006-project-members-and-sales.md)。 |
| 厂家业务员 | `office_user.role = USER` 且 `source = FACTORY_SALES` | 系统管理员开通并分配经销商。加入具体项目后仅可查看，项目中只见已选规格的出厂价，不能担任负责人。 |
| 专职数据录入员 | `office_user.role = DATA_ENTRY` 且 `source = DATA_ENTRY` | 系统管理员指定来源工作区。维护相应商品库的资料、售价和出厂价，不计入主号和工作区员工，不参与小组或项目。 |
| 普通商品录入权限 | `office_user.product_entry_enabled` | 工厂主号可分配本厂普通员工的资料维护权限。经销区的普通员工历史授权已撤回，由系统管理员开设专职数据录入员。普通资料维护权限不含出厂价读取和售价修改。 |

经销商与工厂共用 20 个主号名额。接口区分 `ADMIN/DEALER/USER/DATA_ENTRY` 四种账号标识，业务员以来源区分。工厂主号即使使用 `FACTORY_SALES` 来源也不会被识别为业务员。 [角色与名额迁移](../backend/src/main/resources/db/migrations/20261124_simple_office_permissions.sql)、[工作区服务](../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeWorkspaceService.java)

## 主要数据表关系

```mermaid
erDiagram
  OFFICE_USER ||--o| OFFICE_WORKSPACE : "担任主号"
  OFFICE_WORKSPACE o|--o{ OFFICE_USER : "账号归属"
  OFFICE_USER ||--o{ OFFICE_USER_SESSION : "登录会话"
  OFFICE_WORKSPACE o|--o{ OFFICE_DESIGN_PROJECT : "项目归属与系数下限"
  OFFICE_USER ||--o{ OFFICE_DEALER_SALESPERSON : "厂家业务员"
  OFFICE_WORKSPACE ||--o{ OFFICE_DEALER_SALESPERSON : "管理员分配可见范围"
  OFFICE_WORKSPACE ||--o{ OFFICE_DEALER_TEAM : "管理小组"
  OFFICE_USER ||--o{ OFFICE_DEALER_TEAM : "在本组担任组长"
  OFFICE_DEALER_TEAM ||--|{ OFFICE_DEALER_TEAM_MEMBER : "包括组长和组员"
  OFFICE_USER ||--o{ OFFICE_DEALER_TEAM_MEMBER : "加入小组"
  OFFICE_DESIGN_PROJECT ||--o{ OFFICE_PROJECT_TEAM : "指派小组"
  OFFICE_DEALER_TEAM ||--o{ OFFICE_PROJECT_TEAM : "参与项目"
  OFFICE_USER ||--o{ OFFICE_PROJECT_MEMBER : "参与项目"
  OFFICE_DESIGN_PROJECT ||--o{ OFFICE_PROJECT_MEMBER : "分配成员"
  OFFICE_DESIGN_PROJECT ||--o{ OFFICE_DESIGN_FLOOR : "包含楼层"
  OFFICE_WORKSPACE ||--o{ OFFICE_PRODUCT : "拥有本地商品"
  OFFICE_USER ||--o{ OFFICE_PRODUCT : "首次创建"
  OFFICE_USER ||--o{ OFFICE_PRODUCT : "最后更新"
  OFFICE_PRODUCT ||--o{ OFFICE_PRODUCT_VARIANT : "规格分别保存出厂价与售价"
  OFFICE_PRODUCT ||--o{ OFFICE_PRODUCT_IMAGE : "包含图片"
  OFFICE_PRODUCT_VARIANT o|--o{ OFFICE_PRODUCT_IMAGE : "可关联规格图"
  OFFICE_WORKSPACE ||--o{ OFFICE_PRODUCT_OUTBOX : "产生发送批次"
  OFFICE_USER ||--o{ OFFICE_PRODUCT_OUTBOX : "记录操作人"
```

- **工作区**的 `owner_user_id` 是指向 `office_user` 的唯一外键。每个工作区有一位主号，每个主号最多拥有一个工作区。`office_user.workspace_id` 指向账号所在工作区，即使是主号也写入这项归属。 [工作区迁移](../backend/src/main/resources/db/migrations/20261106_workspace_roles.sql)
- **规格价格与项目系数**由[双价迁移](../backend/src/main/resources/db/migrations/20261211_dealer_pricing.sql)和[计价方式迁移](../backend/src/main/resources/db/migrations/20261212_dealer_pricing_mode.sql)添加字段。商品库使用 `office_product_variant.reference_price` 表示售价，出厂价为 `factory_price`。经销商主号先选定 `office_workspace.pricing_mode`。项目只能沿用该方式，`pricing_coefficient` 为空表示跟随，非空时保存项目原定的倍数或毛利率。经销区调整下限后保留该值，按两者中较高的值计价。详见 [TENANT-012](tasks/TENANT-012-pricing-modes.md)。
- **经销区监管**仅供系统管理员只读查看组织、项目和业务详情。原授权表仅留作历史记录，项目报价和毛利不进入监管查询。监管不产生项目成员关系，具体范围见 [TENANT-008](tasks/TENANT-008-dealer-oversight.md)。
- **小组与项目**通过 [小组及项目关联表](../backend/src/main/resources/db/migrations/20261211_dealer_teams.sql) 记录。同一员工可以在甲组担任组长、在乙组担任组员，在项目中单独担任负责人或协作者。选组时仅将当时在用的员工与单独指派的人合并去重，之后的项目访问只按项目成员授权判断。组员变化与项目名单分别维护，详见 [TENANT-007](tasks/TENANT-007-dealer-teams.md)。
- **项目与楼层**以 `office_design_project.workspace_id` 记录项目归属，楼层通过 `office_design_floor.project_id` 继承项目的访问范围。账号和项目通过 `office_project_member(project_id, user_id)` 建立多对多关系。同一账号可在项目 A 任负责人，在项目 B 任协作者。项目负责人唯一索引保证至多一位，创建和替换成员的服务保证至少一位。未归属工作区的历史项目保留内部成员原有读取范围，须补齐归属才能调整名单。 [项目成员迁移](../backend/src/main/resources/db/migrations/20261029_project_members.sql)、[项目访问校验](../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeProjectAccessService.java)
- **业务员可见范围**由 [经销商与业务员关联表](../backend/src/main/resources/db/migrations/20261210_sales_visibility.sql) 保存。旧账号不自动取得可见关系。管理员撤销时一并移除该区内的项目协作关系。原有其他经销区的分配保持不变。
- **添加来源**记在 [项目成员的 added_by 字段](../backend/src/main/resources/db/migrations/20261210_project_member_additions.sql)。它只记录本次加入的操作人，任何成员被移出时均不级联移除他添加的人。
- **本地商品**以 `office_product.workspace_id` 保留录入来源，规格和图片继续使用来源工作区、商品 ID 的组合外键。所有经销商工作区共用经销商来源的商品，工厂工作区保持本区范围；共享不复制商品，也不更换商品/规格/图片 ID。保存记录 `created_by`、实际 `updated_by`，发送批次记录实际 `actor_id`。跨经销商修改仍写入原来源记录，已绑定供应厂的商品按原来源投递。 [商品表迁移](../backend/src/main/resources/db/migrations/20261124_office_local_products.sql)、[CAT-024](tasks/CAT-024-shared-dealer-catalog.md)
- **会话与审计**由 `office_user_session.user_id` 关联账号。认证开启时，后端按请求核验有效会话和账号状态。停用或重置密码会使现有会话失效。工作区创建、项目成员及授权变更、商品录入权限变更写入 `office_audit_log`。已被商品或发送批次引用的账号，受这些表的外键保护，硬删除会被数据库拒绝。 [认证服务](../backend/src/main/java/com/rsdp/officeproduct/importer/auth/AuthService.java)、[审计服务](../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeAuditService.java)

## 商品权限和 RSDP 审核

1. **本地商品权限**按商品库范围核验。经销商工作区共用商品库，工厂工作区独立。主号、专职数据录入员和获授权的工厂普通员工可在各自范围维护资料。经销商普通员工可查看和选用商品。双价仅由该商品库的专职账号维护。每区 5000 件录入额度继续按商品来源统计。
2. **公共库开关**存于 `office_workspace.shared_catalog_enabled`，由主号控制，同一工作区成员跟随。关闭后，已配置本厂读取绑定的工作区仍可看到授权本厂主库目录，其余工作区在这一路径返回空目录。本地商品查询使用 Office 自有表。 [公共库服务](../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/SharedCatalogService.java)、[主库读取绑定](../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeCatalogAccess.java)
3. **跨系统提交**由 Office 后台读取 `office_product_outbox`，使用专用接入凭证推送已配置工作区的批次。RSDP 按工作区和供应厂绑定核验来源，再生成审核单。Office 人员使用自己的 Office 账号，提交记录保留实际录入人。 [自动投递与审核契约](tasks/INTEG-003-office-product-review.md#自动生成审核单)
4. **公共库审核**在 RSDP 执行。当前 RSDP 要求审核员拥有 `ADMIN` 或 `EDITOR`，并具有 `product:create` 权限。Office 的主号、系统管理员和商品录入员身份均独立于 RSDP 审核权限。正式主档及其变体由 RSDP 管理，整单处理满 7 天后只留精简结论与接收回执。 [审核权限和记录保留](tasks/INTEG-003-office-product-review.md#审核完成后七天清理)

## PostgreSQL 连接身份

Office 后端使用部署配置中的数据源账号连接 PostgreSQL，发布 Compose 使用 `SPRING_DATASOURCE_USERNAME` 对接 `POSTGRES_USER`。使用者身份存于 `office_user`，应用服务按会话和表关系执行业务授权。在所核对的 Office 迁移中，未为各类业务用户定义单独 PostgreSQL 登录角色或行级权限策略。 [部署配置](../compose.deploy.yaml)、[工作区迁移](../backend/src/main/resources/db/migrations/20261106_workspace_roles.sql)

例如，伟豪若配置为工厂工作区，伟豪主号与其员工账号通过同一个 `workspace_id` 归属。主号可给员工开启 `product_entry_enabled` 维护资料，系统管理员可开通该厂专职录入员录入双价。项目负责人由 `office_project_member` 独立分配。RSDP 审核员按 RSDP 权限审核伟豪上传批次。
