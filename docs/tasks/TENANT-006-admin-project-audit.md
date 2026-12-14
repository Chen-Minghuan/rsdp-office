# TENANT-006 系统管理员跨工作区项目巡查

当前分支采用 [经销区只读监管](TENANT-008-dealer-oversight.md)。系统管理员从经销区监管查看业务详情，报价与毛利保持隐藏。以下记录描述主分支合并前的巡查方案。

更新日期：2026-12-14

关联 [TENANT-001 工作区与经销商角色](TENANT-001-workspace-roles.md)、[TENANT-004 角色与授权](TENANT-004-office-role-model.md)、[项目报价](QUOTE-001-project-quotation.md)、[项目阶段](WORKSPACE-006-project-status.md)

## 目标

系统管理员从「项目工作台」直接巡查全部工作区的项目，并能进入楼层查看客户需求、图纸、空间、家具排版、选品、已确认方案、效果图和历史版本。普通成员继续按原工作区和项目授权访问；项目编辑、方案确认和报价调整仍由现有业务角色负责。

## 权限口径（2026-12-05 确认：金额巡查）

- 管理员按 `office_user.is_system_admin` 判定，不写入 `office_project_member`，不新增数据表或迁移。
- 只读放行 `READ` 与 `QUOTE_READ`；`EDIT`、`MANAGE_MEMBERS`、`MARGIN_READ`、`EXPORT_PROJECT`、`EXPORT_QUOTE` 不随管理员身份授予。
- 项目预算和已确认报价金额可进入巡查视图；成本基础（`pricingMode`、`pricingValue`、出厂价）仍由 `MARGIN_READ` 控制，报价导出仍要求 `EXPORT_QUOTE`。

## 实现

### 后端

- `OfficeProjectAccessService`
  - `accessibleProjectIds()` 对系统管理员返回全部项目（含无工作区历史项目）。
  - 新增 `requireProjectRead()` 与 `isSystemAdminView()`；楼层 `READ` 走项目读校验。
  - `can()` 对管理员只返回 `READ` / `QUOTE_READ`，`canManageStatus` 与主号入口保持拒绝。
  - `requireMember()` 保持成员语义，收藏写入、需求 AI 总结生成等写路径继续不对管理员开放。
- `OfficeProjectService`
  - 项目列表 DTO 增加 `workspaceId`、`workspaceName`、`auditView`；工作区名批量查询。
  - 列表请求内一次性解析当前用户视图，避免逐项目查询会话身份。
  - 成员列表读取改走 `requireProjectRead`。
  - 项目预算按**项目所属工作区**解析本地商品参考价；管理员巡查其他工作区项目时不再因自身无工作区显示待补价。
- 图纸与效果图文件读取
  - `/uploads/floor-plan/{file}` 由 `FloorPlanAssetController` 提供：按 `image_id`/`preview_image_id` 找到分析记录的楼层，再走 `requireFloorAccess`。
  - `/uploads/render-previews/{file}` 由 `RenderPreviewAssetController` 提供：从 `RPRE-…` 文件名解析预览记录，再走 `requireFloorAccess`。
  - `/uploads` 静态目录收窄为参考图 `/uploads/images/**`；图纸与效果图不再由静态目录直接提供。
- 收藏读取对管理员放行（只返回其本人收藏记录），收藏写入仍要求项目成员。
- 读接口沿用 `requireFloorAccess` / `requireFloorPermission(READ)` 即放行：画布、购物车、图纸分析、尺寸标定读取、方案确认读取、效果图列表/查询、空间模板、项目/楼层参考图。
- 写接口保持原权限：画布保存、空间复核、方案确认、报价确认/导出、成员与参考图替换、楼层删除、识别上传均拒绝管理员。
- 报价 `latest` / `latest-record` 可读；`latest` 在无 `MARGIN_READ` 时按既有逻辑隐藏成本字段。

### 前端

- 项目列表：`auditView` 时显示「工作区」筛选（默认全部工作区，选项从项目列表派生），新增「所属工作区」列；搜索覆盖项目名称与负责人。
- 项目总览页首显示所属工作区与「只读查看」；隐藏提案日期设置。
- 全局顶栏、画布、项目清单与报价页显示所属工作区与「只读查看」；只读视图不提供保存入口。
- 图纸页在无 `EDIT` 时隐藏上传、重新识别、手绘、移除图纸和应用到画布入口；需求面板隐藏编辑与 AI 总结开关。
- 需求面板只读时不显示 AI 总结开关，避免触发生成写接口。
- 报价页：管理员可见全部项目并读取已确认报价金额，成本列随 `pricingMode` 为空隐藏，导出按钮不显示；工作区账号浮层显示报价入口。
- 管理员无项目时空状态改为「系统暂无项目」。

## 验证

- `mvn -f backend/pom.xml test`：676 项，0 失败，56 跳过（含未配置数据库时跳过的 Postgres 用例）。
- `mvn -f backend/pom.xml -Dtest=OfficeProjectAccessServiceTest,OfficeProjectServiceTest,OfficeProposalPricingTest test`：通过；`systemAdminAuditsEveryWorkspaceReadOnly` 覆盖跨工作区读取、报价可读、编辑/毛利/导出/成员/主号入口拒绝；`budgetPricesResolveLocalReferencePriceForAuditedProjectWorkspace` 覆盖按项目工作区核价。
- `mvn -f backend/pom.xml -Dtest=ProjectAssetControllersTest test`：4 项通过，覆盖图纸/效果图在项目读权限拒绝或记录不存在时不返回文件。
- 新增 `OfficeProjectAuditPostgresTest`：真实 PostgreSQL 下种入两个工作区、同一系统管理员与普通成员，验证管理员列表返回两区项目、楼层与工作区名，成员列表与直接楼层访问仍按授权隔离。该测试受 `RSDP_TEST_POSTGRES_URL` 控制，未配置数据库时跳过。
- `frontend` 执行 `npm run build` 通过（本机未安装 pnpm，使用等价 npm 脚本）。
- 构建后前端服务运行下 `npm run e2e:workflows` 通过；新增 `npm run e2e:admin-audit` 通过（模拟 API）：默认全部工作区、工作区筛选、所属工作区列、总览只读标识与报价页只读入口。
- 未执行：真实后端两工作区、真实管理员账号的端到端巡查；未验证跨工作区本地商品详情图片；本地未配置 `RSDP_TEST_POSTGRES_URL`，`OfficeProjectAuditPostgresTest` 在 Maven 中按条件跳过。

## 2026-12-09 PR #74 评审修复

- **合入 `origin/main` 冲突解决**：合并 `LocalOfficeProductCatalog.byVariantReferences(workspaceId, ...)` 与共享目录 `LocalCatalogReader.Scope.catalog(workspaceId)`；保留 `frontend/package.json` 中的 `e2e:admin-audit` 与 `e2e:channel-copy`；合并 `docs/status.md` 进度记录。
- **空间核对页只读权限**：`SpaceReview.vue` 增加 `readOnly`（`workspace.currentProject?.auditView`），顶部显示 `space-review-audit-badge` 只读提示；只读模式下工具栏仅保留「选择 / 缩放」与「拖动画布」，隐藏撤销/恢复、轮廓编辑条、删除空间、改名、手动画空间、生成空间模板、单空间确认复核与一键复核按钮，禁用用途下拉框，并在逻辑层与键盘事件（`Delete`/`Backspace`、`Ctrl+Z`/`Ctrl+Y` 等）拦截修改。
- **报价页跨工作区同步顶栏**：`workspace.ts` 新增 `selectProjectContext(projectId)`，`quotes.vue` 切换 `projectId` 时同步更新顶栏 `audit-view-badge` 所属工作区名称，不触发额外楼层画布加载。
- **Postgres 权限测试修复**：`OfficeProjectAuditPostgresTest.seedTwoWorkspaces` 补充必填 `dealer_slot_no`（`1`、`2`）。
- **验证**：
  - `mvn -f backend/pom.xml test`：729 项运行、0 失败、76 跳过（`OfficeProjectAuditPostgresTest` 因本地未配置 `RSDP_TEST_POSTGRES_URL` 跳过）。
  - `frontend` `npm run build`（本机无 `pnpm`）通过。
  - `e2e-admin-audit.mjs`（补充报价页跨工作区切项目顶栏同步与空间核对只读拦截断言）、`e2e-space-review.mjs`、`e2e-quotes.mjs`、`e2e-workflows.mjs` 通过（均使用模拟 API）。

## 已知限制

- 本地商品详情与图片接口仍按工作区隔离，管理员巡查清单以购物车/报价快照为准。
- 项目/楼层参考图仍通过登录会话保护的 `/uploads/images/**` 静态路径提供，未再按项目追加校验；文件名不可猜测。
- 需求 AI 总结为生成写操作，管理员只读原文。
- 列表一次返回全部工作区项目，规模增大后需要服务端分页或工作区参数。

## 2026-12-14 合并复核

- 使用系统管理员身份巡查历史项目时，旧负责人关系也不授予项目阶段变更、项目收藏写入或需求总结生成。效果图详情返回持久化的任务状态，巡查不会推进任务或运行模型审核。已落盘的效果图按楼层授权流式读取，兼容转成 PNG 后比下载文件更大的历史图。
- 巡查预算以所属工作区的公共库开关、同款覆盖和本地规格价格为准。存量清单中有数量但缺少商品标识的行标记待补价。
- 图纸页从当前图纸已保存的识别编号读取预览和房间结果，旧图纸只使用已核对的来源关联。识别结果尚未应用时仍可查看预览，巡查视图不会把结果导入画布。
- 空间核对保留主分支的手动画区和演示入口移除。3D 白模、通道属性和项目需求支持只读查看。报价顶栏显示所选报价项目的工作区，报价筛选不改变正在编辑的楼层。

本轮整合以 `main` 的 `07026d1c` 为基线，保留 PR #86 的一键复核修订检查和 PR #95 的新排版操作方式。修复提交为 `736597f9`。

- `mvn -f backend/pom.xml test` 共 756 项，678 项通过，78 项跳过。`OfficeProjectAuditPostgresTest` 在临时 PostgreSQL 16 另行实跑，覆盖两个工作区和有管理员负责人关系的历史项目。
- `pnpm install --frozen-lockfile` 与 `pnpm build` 通过。Chromium 模拟 API 通过 `e2e:admin-audit`、`e2e:scheme-render-entries`、`e2e:drawing-entry`、`e2e:quotes`、`e2e:space-review`、`e2e:space-review-race`、`e2e:module-selection`、`e2e:layout-planning`、`e2e:preview-drag`、`e2e:white-model`、`e2e:workflows` 和 `MOCK_API=1 pnpm e2e:smoke`。
- 本轮未执行真实账号巡查、真实商品主库或生图服务联调及生产部署。
