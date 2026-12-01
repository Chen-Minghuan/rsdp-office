# WORKSPACE-007 楼层删除

状态：已实现并通过构建、Java 全量测试（含 PostgreSQL 并发专项）与模拟 UI 验证；真实业务验收待执行
日期：2026-11-28（2026-12-01 修复默认新库缺表）

## 目标

项目设置对话框（`ProjectSettingsDialog.vue`）楼层列表每行右侧提供删除按钮；点击弹出原生 `<dialog>` 确认弹窗（沿用 FavoriteFolderDialog 模式），明确提示操作不可恢复，确认后删除该楼层及其全部关联数据。

## 业务规则（用户确认）

1. **项目至少保留一个楼层**：删除最后一层被后端拒绝（`BusinessException("项目至少需要保留一个楼层")`），前端最后一层的删除按钮禁用并以 title 提示原因。
2. **历史报价单保留**：`office_quotation` / `office_quotation_line` 为历史快照（`floor_id`/`floor_name` 反范式存储、无 FK），不阻止删除也不随楼层删除；确认弹窗文案说明"历史报价单保留"。
3. **方案确认先软删后随楼层硬删**：`office_proposal_confirmation.floor_id` 为无级联 FK，随楼层删除前必须先清理该表；沿用 `resetProjectData` 惯例先置 `retired=true` 再在同一事务硬删。历史报价单 `proposal_confirmations_json` 中的确认 ID 仅为快照出处、无代码回读，悬空可接受。

## 数据清理范围（同一事务，子表→父表）

楼层 `floorId` 同时是画布/图纸等业务表 `project_id` 的隔离键。`OfficeProjectService.deleteFloor`（`@Transactional`，项目 EDIT 权限 + 项目级锁内核验楼层归属与末层计数 + `workspaceLocks.lockWorkspace(floorId)`）依次删除：

- 遗留空间链路：`floor_plan_design_scene`（按 `project_id`）→ 按 `scene_id` 删除 `floor_plan_operation_receipt`、`floor_plan_confirmation`、`floor_plan_calibration`、`floor_plan_design_revision`；`floor_plan_document`（按 `project_id`）→ 按 `asset_id` 收集 `floor_plan_page` → 按 `page_id` 删除 `floor_plan_source_scene`（其 `analysis_id` 引用识别批次，须先于批次删除）
- 识别链路：`floor_plan_analysis`（按 `project_id`）→ 按 `analysis_id` 删除 `floor_plan_scene_revision`、`floor_plan_room`
- `office_render_preview`、`office_space_template`、`office_cart`、`office_canvas`（均按 `project_id`）
- `office_room_scheme`（FK 引用楼层行）
- `office_proposal_confirmation`（FK 引用楼层行，先 retired 再硬删）
- 最后删除 `office_design_floor` 行并审计 `FLOOR_DELETED`

明确不删除：`office_quotation`/`office_quotation_line`（历史快照）、`image_assets` 与 `/uploads` 文件（共享注册表，孤儿引用可接受，GC 列为后续）、`office_project_favorite_item`（按真实项目 ID）。

新增 mapper 方法：`RenderPreviewMapper.deleteByProject`、`SpaceTemplateMapper.deleteByProject`、`OfficeProposalConfirmationMapper.deleteByFloor`、`FloorPlanOperationReceiptMapper/FloorPlanCalibrationMapper/FloorPlanDesignRevisionMapper.deleteBySceneIds`（foreach IN，空列表跳过）。

## 前端

- `useWorkspaceApi.deleteFloor(projectId, floorId)` → `DELETE /api/v1/office/projects/{projectId}/floors/{floorId}`。
- `workspace` store `deleteFloor(floorId)`：调用 API 后从 `project.floors` 移除；删除的是当前激活楼层时 `useOfficeStore().$reset()` 并 `activateFloor(剩余首层)`（复用其选中记录写入与 `?floorId=` 路由替换）。浏览器侧清理（尽力而为，不阻塞）：office store 新增 `removeDraft(workspaceId)` 删除该楼层 localStorage 画布草稿；`utils/floorClientData.ts` 的 `clearFloorClientData` 额外清理 IndexedDB `rsdp-office-files/floorFiles` 中该楼层的图纸缓存。
- `ProjectSettingsDialog.vue`：楼层行容器由 `<label>` 改为 `<div>`（避免删除按钮点击触发输入聚焦），行尾 trash 按钮（`canEdit` 且非最后一层可点）；确认弹窗为嵌套原生 `<dialog>`（warning 图标红盒警告、红色确认按钮、删除期间禁用取消与关闭、inline 错误提示）。删除在确认时立即执行，不并入 `保存修改` 批处理（不可逆且与重命名独立，沿用收藏夹删除先例）。头部说明补充"删除楼层会同时删除该楼层的全部设计数据"。

## 末层保护并发修复（2026-11-30）

原实现先查 `floorCount` 再加锁，且锁 key 为楼层 ID：同项目两个并发删除**不同楼层**的请求持有不同 advisory lock、互不阻塞，项目剩两层时可能都读到计数 2 并通过校验，最终删成零层。修复：

- `OfficeWorkspaceLockMapper.lockProject(projectId)`：项目级 `pg_advisory_xact_lock`，seed `73001`（与楼层锁 seed 0、成员锁 seed 391706 区分，互不互斥）。
- `deleteFloor` 顺序调整为：权限/项目存在性检查 → `lockProject(projectId)` → **锁内**重新核验楼层归属与末层计数 → `lockWorkspace(floorId)` → 清理。锁顺序固定为项目锁 → 楼层锁，无其他路径先持楼层锁再取项目锁，不构成死锁环。
- `createFloor` 不加项目锁：创建只增加楼层数，不威胁"至少一层"不变量。

## 前端列表竞态修复（2026-11-30）

`refreshProjects()` 响应到达后整体替换 `projects` 数组，原实现没有请求版本保护，与删除并发时有两个竞态：先于删除发出的重取响应晚到会把含已删楼层的旧快照写回（楼层"复活"）；`deleteFloor` 在 `await` 前缓存的 `project` 引用可能已被替换，过滤赋值落到脱离 store 的旧对象上（删除静默失效）。修复：

- store 模块级 `projectListVersion` 计数器：本地增删改（`createProject`/`addFloor`/`deleteFloor`）成功后递增；`refreshProjects` 请求前记录版本，响应到达时版本不一致即整体丢弃（与 `withStatusOverrides` 的 status 字段级保护互补）。
- `deleteFloor` 对齐 `updateProjectName` 范式：`await` 前只取 `projectId`，API 成功后重新 `find` 当前 project 对象再过滤 `floors`，切换剩余首层也基于重新查找的结果。
- 回归：`e2e-project-floors.mjs` 新增延迟旧快照用例——删除 2F 前触发 `refreshProjects` 并挂起在删除前快照上，响应晚于删除到达，断言已删楼层不复活、选中记录保持 `OFLR-1`。

## 切换中删除目标楼层竞态修复（2026-11-30）

`activateFloor` 在加载开始前就设置 `currentFloorId` 与 `switching`；此时经设置对话框删除该目标楼层，接管调用 `activateFloor(剩余楼层)` 会被在途 `switching` 短路，且原切换继续加载已被删除的楼层，留下指向已删除楼层的失效选中状态。修复（`workspace` store）：

- 删除 API 发出前，若 `activeFloorTransition` 指向目标楼层则先 `await` 其落定——切换期间楼层仍存在，加载不接触已删数据，落定后 `switching=false`，接管不再被短路。
- 模块级 `pendingFloorDeletions` 集合：删除 API 在途期间（楼层仍在列表中）`activateFloor` 对该楼层直接放弃，封闭"切换落定 → 楼层移除"之间的窗口。
- 接管逻辑不变：`currentFloorId === floorId` 时 `$reset` office 并激活同项目剩余首层；此时不存在指向其他楼层的在途切换（切换会先行改写 `currentFloorId`）。
- 回归：`e2e-project-floors.mjs` 新增用例——挂起目标楼层购物车读取使切换停在加载中，此时经对话框删除该楼层，断言删除请求在切换落定前不发出，释放后接管到剩余楼层（URL、`currentFloorId`、office `workspaceId` 一致）。

## 默认新库缺表修复（2026-12-01）

默认 `schema.sql` 未包含 Spatial 场景与空间模板表，`SchemaInitializer` 又未注册对应迁移。两层项目删除空楼层时，末层保护可通过，但清理链路无条件查询 `floor_plan_design_scene`，随后还会访问 `floor_plan_document` 和 `office_space_template`，因此第一张缺表就使事务回滚；只补第一张表仍会继续失败。

- `SchemaInitializer` 在 `schema.sql` 后按顺序执行已有幂等迁移 `V20261014__spatial_scene_initial.sql`、`V20261015__space_template.sql`，同时覆盖新库和已经缺表的存量库，不修改删除业务规则，也不捕获缺表异常绕过清理。
- `OfficeFloorDeletePostgresTest` 新增 `defaultInitializationDeletesEmptyFloorThroughApiWithOrWithoutLegacyTables` 参数化用例：分别覆盖默认新库与旧空间表已存在的库。默认新库仅经生产初始化器建表；两种场景均插入一个真实项目和两个空楼层，再次初始化确认数据保留，然后经真实 Controller 的 `DELETE /api/v1/office/projects/{projectId}/floors/{floorId}` 路由、真实 Mapper 与事务执行删除，断言目标层删除且另一层保留。
- 本地 Docker 配置不改：启动迁移可修复已有数据卷，单纯增加首次初始化挂载不能覆盖存量库。空间模板文档同步为启动自动迁移，手工 SQL 仅保留为独立运维选项。

## 验证记录（2026-12-01 新库缺表修复，本机）

- 默认 Maven `JAVA_HOME` 指向 JDK 17，首次编译未进入测试；改为仅在命令内使用 `D:\Java\jdk-21` 后完成以下验证。
- `mvn -f backend/pom.xml -Dtest=OfficeFloorDeletePostgresTest test`：配置 PostgreSQL 测试连接后实际执行 3 项，0 失败、0 错误、0 跳过。参数化用例在默认新库和旧空间表已存在两种场景下均通过真实 `DELETE` 控制器路由删除，并断言只剩一层；使用随机独立 schema，结束后清理，未改写现有业务项目。
- `mvn -f backend/pom.xml test`：配置现有两组 PostgreSQL 测试连接后，560 项，0 失败、0 错误、0 跳过，数据库门控测试全部实际执行。
- `git diff --check` 通过；保留工作区已有 `application.yml` 本地配置改动，未纳入本修复。
- 本轮仅后端与文档改动，未运行前端构建或 mock UI，未做真实页面业务验收。

## 验证记录（2026-11-30 切换中删除竞态修复，本机）

- `pnpm build` 通过。
- `pnpm e2e:project-floors`（含新增"删除在途切换目标楼层"回归）通过；反向验证：临时移除删除前的切换落定 `await` 后该用例如期失败（删除请求在切换落定前即发出，`['OFLR-1']` vs 期望 `[]`）。
- Playwright 经 `PLAYWRIGHT_EXECUTABLE_PATH` 指向本机 Chrome 执行，mock 拦截，未做真实后端联调。
- `git diff --check` 通过。

## 验证记录（2026-11-30 前端竞态修复，本机）

- `pnpm build` 通过。
- `pnpm e2e:project-floors`（含新增竞态回归）通过；反向验证：未做版本递增的实现下该用例如期失败（旧快照恢复 `['OFLR-1','OFLR-2','OFLR-3']`）。
- `pnpm e2e:workflows`、`pnpm e2e:project-status`（含既有延迟响应回归）、`pnpm e2e:project-refresh` 通过。Playwright 浏览器未安装，经 `PLAYWRIGHT_EXECUTABLE_PATH` 指向本机 Chrome 执行，均为 mock 拦截，未做真实后端联调。

## 验证记录（2026-11-30 并发修复，本机）

- `mvn -f backend/pom.xml test`（JDK 21，配置 `RSDP_TEST_POSTGRES_URL`/`RSDP_TEST_DATABASE_URL` 指向开发库）：527 项、0 失败、0 错误、0 跳过——PostgreSQL 门控测试本次全部实际执行。
- `OfficeProjectServiceTest` 新增 `deleteFloorLocksProjectBeforeVerifyingFloorAndCount`：`InOrder` 断言 `lockProject(projectId)` 先于 `selectById`/`selectCount`，`lockWorkspace(floorId)` 在计数之后。
- 新增 `OfficeFloorDeleteConcurrencyPostgresTest`：真实库双连接并发删除同项目最后两层——控制连接预持项目锁保证两线程真实争用，断言恰好一个成功、另一个报"项目至少需要保留一个楼层"、最终剩余一层。反向验证：临时移除 `lockProject` 后该测试如预期失败（两个请求均成功 `[ok, ok]`），恢复后通过。
- `git diff --check` 通过。本轮仅后端改动，未涉及前端构建与 UI 回归。

## 验证记录（2026-11-28 本机）

- `mvn -f backend/pom.xml test`：523 项、0 失败、0 错误（PostgreSQL 门控测试因未配置 `RSDP_TEST_POSTGRES_URL` 跳过，不计为数据库验收）。`OfficeProjectServiceTest` 新增 4 用例：删除清理链路（verify 各 mapper 清理调用与审计）、最后一层拒绝、跨项目/未知楼层拒绝、无 EDIT 权限拒绝。
- 新增 `OfficeFloorDeletePostgresTest`（RSDP_TEST_POSTGRES_URL 门控）：真实库验证六条新增删除语句可执行、方案确认删除后楼层行 FK 不再阻止删除——本机未配置环境变量，跳过未执行。
- `pnpm build` 通过。
- `pnpm e2e:project-floors`（自起 .output 预览服务、拦截 API）：新增删除楼层用例——三个楼层均有删除按钮；删除激活的 3F 经确认弹窗后 URL 切到 OFLR-1、楼层树不再显示 3F、`rsdp-office-workspace-v1:MOCK-USER` 选中记录切换、OFLR-3 本地草稿清理；再删 2F 后最后一层的删除按钮禁用且 title 为"项目至少需要保留一个楼层"。通过。
- `pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过。
- 未做真实后端联调与真实角色页面验收。

## 后续观察项

- `/uploads` 上传文件与 `image_assets` 的孤儿数据 GC。
- 项目级删除入口尚无，删除整个项目的清理链路可在本任务基础上扩展。

## 2026-12-01 PR #33 合并修复

- 楼层删除取项目锁及楼层工作区锁，再独占楼层行。识别批次创建与后台写回在各自事务中取得该行的共享键锁。删除提交后，等待中的上传返回「楼层不存在」，迟到的识别进度和结果不落库。画布和购物车在获取工作区锁后也用新查询确认楼层仍存在。
- 图纸缓存沿用 IndexedDB v2，按当前账号与无账号旧键的主键范围删除。读取旧记录时补齐楼层和账号字段，关闭用完的连接。可读取试用时已经升级到 v3 的浏览器缓存。
- 隔离 PostgreSQL 上的默认新库及旧表场景均验证上传等待删除事务、提交后被拒绝且不产生识别批次。Java 全量 595 项通过、0 跳过，另补测迟到的识别结果不会落库。
- 前端构建及楼层、列表刷新、项目阶段、识别进度、工作流、冒烟共六项模拟回归通过。楼层测试覆盖旧标签页持有 v2 连接时的删除，以及缺楼层字段的旧键清理和其他账号缓存保留。用本机 Chrome 另核对了 v1 恢复与 v3 兼容。`e2e:drawing-entry` 在基线 `f4e3295` 与修复版均等待「当前图纸：7.png」标题超时。真实业务联调未执行。
