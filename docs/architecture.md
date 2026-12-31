# 架构与空间数据契约

更新日期：2026-11-15。本文区分当前实现与后续目标契约；新增目标字段和模型不代表现有 API 已支持。
业务依据见 [产品需求](product-requirements.md)，迁移差距见 [进度表](status.md)。
首期 PDF/PNG 闭环的详细设计见 [Spatial 架构](../Spatial_Canvas_Engine_空间解析编辑与无限画布系统架构设计_V1.1.md)、[数据协议](../Spatial_Scene_数据协议规范_V1.0.md)与[实施方案](../Spatial_Canvas_Engine_前后端开发实施方案_V1.0.md)。
编码前固定的规则见 [几何](spatial/geometry-rules.md)、[接口/存储](spatial/api-storage-contract.md)、[确认失效](spatial/confirmation-rules.md)和[真实样本](spatial/recognition-validation.md)四份附件。

## 1. 服务职责

| 模块 | 负责内容 | 当前入口 |
| --- | --- | --- |
| Nuxt/Vue 前端 | 文件选择、画布视图、几何编辑、排版、确认交互与结果呈现 | `frontend/`，本地 3001 |
| Java 业务后端 | 商品生命周期、项目与场景保存、识别任务编排、确认快照、推荐与生成任务编排 | `backend/src/`，本地 8082 |
| .NET CAD 服务 | DWG/DXF 几何解析、单位/目标图处理、质量报告、规范预览 | `backend/cad-parser/`，宿主机 8091 |
| 外部识别/推荐/生成能力 | PDF/PNG 真实识别、商品匹配辅助、效果图生成 | 按实际接入任务定义；未接通时不得当真实能力 |
| PostgreSQL 与文件存储 | 保存项目数据、商品、版本及资产关联 | 数据库宿主机 5434；资产持久存储方案待任务落实 |

浏览器通过 Java 业务接口调用解析与后续服务，不依赖外部服务的内部端口或直接持有服务凭据。

Office 到 Office 的商品同步由接收端 Java 后端内置 `ProductSyncService` 执行，默认关闭。服务使用显式配置的源工作区主号，通过已有登录、工作区核对、商品分页/详情和私有图片接口拉取；不直接连接源数据库。每件商品在本机事务内更新主档、有效规格、图片及参考价，保持稳定 ID，使用原商品保存工作区锁及本机修改冲突保护。`office_product_sync_state` 和 `office_product_sync_run` 分别持久化商品版本/冲突及整轮状态/退避时间。只同步商品，不写项目、图纸、画布、排版、确认、清单或审核投递；源缺失整件商品不会自动删除本机副本。`GET /api/v1/office/local-products/sync-status` 按本工作区商品维护权限读取状态。配置、旧 Python 工具退役及验证见 [DEV-001](tasks/DEV-001-test-product-sync.md)。

办公工作区用 `workspaceType` 区分经销商（`DEALER`）和工厂（`FACTORY`）。`GET /api/auth/me` 和登录响应返回账号所属工作区类型，未分配工作区时为 null。系统管理员通过 `POST /api/v1/office/admin/workspaces` 的可选 `workspaceType` 创建，缺省为 `DEALER`。通过 `PATCH /api/v1/office/admin/workspaces/{workspaceId}/type` 提交 `{ workspaceType }` 更新已有工作区并留审计。类型用于工作区和主号展示及开户默认来源，项目访问按工作区和项目成员授权校验。顶栏用户信息菜单按权限提供工作区账号和商品报价入口。主号可管理工作区和报价，成员可按获授权限查看已确认的报价。见 [TENANT-001](tasks/TENANT-001-workspace-roles.md#2026-11-19-伟豪账号与工作区)、[TENANT-003](tasks/TENANT-003-workspace-account-center.md)。
解析算法继续复用已有 CAD 服务。外部响应通过显式适配层进入统一业务模型。

登录后展厅使用独立 Nuxt 页面 `/home`，首次无回跳地址登录进入展厅。工作台和创建项目沿用已有工作区服务。首页默认内容及 AI 示意图随前端发布，`GET /api/v1/office/homepage` 返回共享文案、案例和图片的覆盖项。Java 在 `office_homepage_entry` 按槽位保存覆盖项，逐次写入以版本做并发核对。`/api/v1/office/admin/homepage/**` 的写操作要求真实系统管理员会话。替换图片按 ID 和版本经认证接口读取。恢复默认图片会移除该槽位的覆盖项。

案例新增和联合修改分别使用 `/api/v1/office/admin/homepage/cases` 的 multipart `POST` 与 `/{id}` 的 multipart `PUT`，文案与图片在同一事务生效。已有 JSON 案例编辑和单张图片接口仍支持存量调用。自定义案例保留创建顺序，删除预置案例会在快照记录 `removedCases`，避免从前端默认数据重新展示。删除自定义案例会同时移除内容和图槽，案例修改及删除会校验文案和图片版本。

首页文案和首屏封面联合编辑使用 `/api/v1/office/admin/homepage/copy` 的 multipart `PUT`。事务内核对文案与封面各自的版本，一起保存文案和替换图或恢复默认封面。原有 JSON 文案保存接口仍可用。

## 2. 核心数据关系（目标模型）

项目阶段由项目负责人或所属工作区主号人工维护（`PATCH /api/v1/office/projects/{projectId}/status`，后端核验权限并记录审计），`office_design_project.status` 是唯一事实来源，取值为 `DESIGNING / DELIVERING / COMPLETED`，新建项目默认 `DESIGNING`；项目列表返回 `canManageStatus`，仅负责人/主号可见修改下拉，其他成员只读。区域进度仍按方案确认读时派生，见下段。详见 [WORKSPACE-006](tasks/WORKSPACE-006-project-status.md)。

项目列表接口同时返回区域进度字段 `zoneTotal` / `zoneDelivered`：区域为楼层最新画布 `objects_json` 中 `kind=zone` 的对象（每楼层取 `created_at` 最新一行，无画布按 0 计，解析失败按 0 计）；所在楼层方案存在未失效（`retired=false`）确认**且该区域购物车数量合计 > 0**（`office_cart` 按楼层与 `zone_id` 聚合，未分区行不计入）的区域计入 `zoneDelivered`，购物车为 0 的区域视为设计中；前端按 `zoneDelivered / zoneTotal` 计算进度百分比，`zoneTotal` 为 0 时显示占位。

客户端刷新契约：项目列表由应用外壳 `workspace.init()` 拉取一次，此后不随路由自动重取；阶段与区域进度只能由列表接口给出（阶段人工维护、进度读时派生），因此进入工作台项目列表视图时 `workspace.refreshProjects()` 静默重取（保留旧数据避免闪烁、不重置 office 画布状态，首次加载仍由 `init()` 负责）。方案确认、确认失效（画布保存/清单变化）与新增楼层均不主动失效列表，依赖进入列表时的重取获得最新阶段与进度；若未来出现需要实时阶段的其他消费方（如侧栏角标），再引入版本号广播式失效。人工保存阶段与重取竞态由 store 的 `statusOverrides` 防护：重取响应发出之后才保存的阶段以人工保存值为准，不被迟到的旧响应覆盖。回归见 `pnpm e2e:project-refresh` 与 `pnpm e2e:project-status`（延迟响应用例）。

```text
DesignProject（项目资料与客户需求备注）
  └─ DesignFloor（floorId 作为既有 projectId 工作区隔离键）
       ├─ SourceAsset / SourcePage / RecognitionRun
       ├─ SourceScene（识别原始几何及质量，保留版本）
       ├─ DesignScene（可编辑世界坐标与版本）
       │    ├─ Space（建筑房间及功能分区、确认状态）
       │    ├─ Wall / Opening / Obstacle / Underlay
       │    └─ Layout（布局版本）→ Placement（家具需求与占地）
       └─ ConfirmedProposal（确认快照）
            ├─ ProductSelection（Placement → Product → Variant）
            └─ RenderJob / RenderArtifact

Product / Variant → AvailabilityRevision（上下架、尺寸、价格等变化）
Viewport（平移、缩放）独立于上述物理几何
```

2026-10-17 曾移除项目资料及 office_project 表，历史迁移见 [WORKSPACE-001](tasks/WORKSPACE-001-remove-project-info.md)。2026-10-26 按最新需求新增 `office_design_project` / `office_design_floor` 和项目树、创建项目/楼层、添加楼层、修改客户需求接口。项目保存名称、需求备注及需求修订；楼层保存项目归属、名称和排序。

楼层空间规划使用 `office_floor_space_plan`，按现有楼层 ID 单独保存有序节点和修订号。房间可直接挂楼层或引用同楼层的分区 ID，标准用途可空。画布关联使用该楼层已保存的空间 ID，新增关联时复核归属及唯一性。规划节点独立于识别和设计几何。详见 [WORKSPACE-008](tasks/WORKSPACE-008-project-space-plan.md)。

楼层的 `floorId` 直接作为既有业务表 `project_id` 与路径 `projectId` 的隔离键，复用上传、画布、模板、选品和预览能力。旧 `OFFICE-PROJECT-001` 项目与楼层映射保留历史数据。启动时只初始化表结构，项目和楼层由用户创建；上传与画布保存核验所选楼层存在。前端按楼层隔离 Office localStorage、识别 sessionStorage 和 IndexedDB 原图，切层时保存旧层并完整加载目标层，过期响应不得污染当前层。客户需求只作提醒，不自动使几何变化或替代下游复核。实现见 [WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md)。

2026-11-20 项目需求增加只读展示用 AI 总结：`POST /api/v1/office/projects/{projectId}/requirements/summary` 按 `requirementsRevision` 获取或生成结构化 `keyPoints`，后端核验项目权限并读取当前原文。原文仍由 `customerRequirements` 保存，AI 总结单独写入 JSONB 及原文修订、模型、提示词版本和生成时间；总结不参与下游排版、推荐或报价输入。需求修订由专用 Mapper 原子递增，总结写入使用显式 JSONB 转换和原文修订条件；旧响应与过期结果不得成为当前展示。缓存请求合并当前仅覆盖单 JVM。实现和验证边界见 [WORKSPACE-004](tasks/WORKSPACE-004-project-requirements-ai-summary.md)。

2026-12-14 项目需求支持多附件与多来源总结。新增 `office_project_requirement_attachment`，保存项目归属、附件 ID、元数据、私有存储键、解析正文与状态。文件存于独立私有目录，附件列表仅提供元数据。 `GET /api/v1/office/projects/{projectId}/requirements/attachments` 沿用项目读权限，在同一数据库快照中返回 `attachments`、`requirementsRevision` 和 `customerRequirements`，系统管理员可只读巡查。上传和删除要求项目 EDIT，成功后原子递增 `requirements_revision`，同项目并发上传用项目行锁串行化数量检查。前端附件操作绑定当前会话，项目内多个面板共享附件状态，迟到的旧修订不能覆盖新状态。总结按稳定顺序组合手工补充和 READY 附件，任何 FAILED 附件阻断；长文档允许中间分块无明确要点，并限制同步分块数量和调用耗时。实现和验证见 [WORKSPACE-007](tasks/WORKSPACE-007-project-requirement-attachments.md)。

2026-12-17 项目需求决策卡写入要求项目 EDIT。保存携带打开答题卡时的 `requirementsRevision`，服务端锁定项目后核验修订，并在同一条 SQL 更新答案 JSON、需求正文及修订。无变化时直接返回当前修订。用户改选的答案用于更新可以明确匹配的需求要点，AI 预填保留来源且优先保留用户已确认的值。详见 [WORKSPACE-011](tasks/WORKSPACE-011-requirements-decision-card.md#2026-12-17-pr-112-合并修复)。

2026-12-18 需求附件 AI 解析预览读取当前已保存的需求正文。只有来源为 `confirmed` 的决策卡答案可覆盖明确对应的要点。独立的附件条件去重后追加，金额中的千位分隔符保留在预览文案中。预览仅返回结论，由用户确认保存。

项目工作台用 `GET /api/v1/office/projects?includeBudget=false` 加载项目、楼层和成员，再用 `GET /api/v1/office/projects/budgets` 异步读取以项目 ID 为键的预算。两个接口独立核验当前账号的项目可见范围。预算按可见项目楼层的购物车规格批量取得定价规则，经销区项目按各自系数和出厂价计算单价，按数量汇总并保留 `COMPLETE`、`PENDING_PRICING`、`UNAVAILABLE` 三种状态。`GET /api/v1/office/projects` 默认继续随项目返回预算。报价按选中规格批量读取展示资料，供应商出厂价仍使用原 RSKU 授权。商品库页面用 `GET /api/v1/products/page` 读取服务器过滤后的当前页，页面和预算的可见范围都由 Office 会话决定，RSDP 再按目录账号的上限判定。楼层页面等待画布、购物车和必要的空间模板恢复，设计用商品目录在后台加载。目录响应按当前账号、楼层和请求实例核对，清单参考金额等待目录就绪。后端目录的 30 秒缓存合并同范围的并发冷刷新。见 [PERF-001](tasks/PERF-001-office-read-performance.md)、[PERF-002](tasks/PERF-002-batch-prices-catalog-pagination.md) 和 [PERF-004](tasks/PERF-004-canvas-catalog-loading.md)。

2026-10-29 项目成员（PROJECT-004）：`office_project_member(project_id, user_id, role)` 记录项目成员——每项目恰好一位 `LEADER`（服务层保证至少一位、`role='LEADER'` 偏唯一索引保证至多一位）、零至多位 `COLLABORATOR`（不与负责人重合、不重复、须为有效在用用户）；创建项目单事务写入项目/楼层/成员，成员替换在事务内完成。当前成员增删和授权以 [TENANT-006](tasks/TENANT-006-project-members-and-sales.md) 为准。访问控制集中在 `OfficeProjectAccessService`（楼层→项目→成员解析），仅在 `rsdp.auth.enabled=true` 时强制：非成员访问项目数据返回 `Result.code=403`（`AccessDeniedException`）；关闭时保持开发行为。项目接口：`GET/PUT /api/v1/office/projects/{projectId}/members`、`GET /api/v1/office/users/assignable`（按用户名/显示名模糊搜索在用用户，≤20 条）。画布/选品/消息等既有楼层接口已接入 `requireFloorAccess`；图纸识别、效果图、模板接口的鉴权收口与旧项目成员补录留待后续。见 [PROJECT-004](tasks/PROJECT-004-project-members.md)。

2026-12-10 项目总览固定参考图（PROJECT-006）：所有项目总览直接显示 `frontend/app/assets/project-reference-cover.png`，由 Nuxt/Vite 打包，不上传、不识别、不写入项目数据。项目创建/设置的项目图片入口、前端项目级 `referenceImages` 读写、`PATCH /api/v1/office/projects/{projectId}/references` 及 Java 项目 DTO/实体图片字段已移除。历史 `office_design_project.reference_images` JSONB 列和已上传文件保留，但当前应用不再读写，不做删列或清空迁移。见 [PROJECT-006](tasks/PROJECT-006-fixed-project-reference-cover.md)。

2026-12-15 项目总览参考图支持上传：`POST /api/v1/office/projects/{projectId}/reference-image`（multipart `file`）要求项目 EDIT 权限，仅允许 JPG/PNG 且不超过 10MB，文件写入后端 `uploads/project-cover/`，文件名为“项目 ID + 原格式扩展名”（如 `OPRJ-xxx.png` / `.jpg`），更换格式时清理旧扩展名文件；`GET /api/v1/office/projects/{projectId}/reference-image` 要求项目 READ 权限，无上传文件时返回 404，前端回退固定默认参考图。项目级 `referenceImages` 字段与旧 `PATCH /references` 仍保持退役。

2026-12-18 UPLOAD-004/005/006/007：仅上传未识别图片时 `/canvas` 正常显示并使用 IndexedDB 本地上传图片作底图；项目总览上传楼层图纸后默认不自动识别，由用户点击「识别图纸」触发；画布已有空间时在识别开始前弹窗确认，清空后开始识别并在完成后通过画布与选品事务删除全部空间及家具/泡泡图/设施/购物车并应用最新结果，取消不开始识别且不改动画布；画布为空时识别完成自动应用，其他已有设计编辑时提示并保留原稿；识别进行中进入 `/canvas` 只显示当前图纸识别状态而不渲染画布；旧 `?view=drawing` 图纸识别页与 `ProjectDrawingRecognition.vue` 已删除，带 `floorId` 的旧地址重定向到同楼层总览，仅 `?view=drawing` 回到项目列表；新建项目侧栏仅保留项目名称、成员和楼层规划，客户需求在创建后从项目总览左侧栏编辑；楼层参考图空状态撑满右侧栏并居中上传入口。见 [UPLOAD-004](tasks/UPLOAD-004-canvas-entry-guard.md)、[UPLOAD-005](tasks/UPLOAD-005-canvas-local-underlay.md)、[UPLOAD-006](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md)、[UPLOAD-007](tasks/UPLOAD-007-overwrite-zones-on-recognition.md)。

2026-12-23 UPLOAD-008 总览删除楼层平面图：具备项目 EDIT 权限且非文档手画楼层在「识别图纸」下方显示 `overview-delete-drawing`（当前楼层无 `files[0]` 时隐藏），二次确认后由 `store.clearFloorDrawingAndSpaces` 读取最新远端画布/购物车核对图纸身份与锁定空间，复用 `planZoneDeletion` 与一次 `canvas/cart-transaction`（`forceOverview`，携带远端 revision/version/schemeToken CAS）删除 `files`、清空 `floorPlan` 与全部空间内容/空间选品并置 `blank: true`，保留楼层级无 `zoneId` 对象和参考图，不新增后端接口。成功后清理 sessionStorage 识别任务、识别视图与 IndexedDB 当前 `floorFiles` 记录（原图先备份至 `floorFileBackups` 供撤销回读），并推入 `atomicCart` 撤销快照；锁定空间、图纸不匹配或 CAS 冲突时不写入。详见 [UPLOAD-008](tasks/UPLOAD-008-overview-floor-drawing-delete.md)。

2026-12-23 SPACE-003 空间核对页工具栏一键清除空间：`SpaceToolbar` 通过可选 `clearSpaces` prop 在最右侧渲染「一键清除空间」按钮（仅 `SpaceReview.vue` 传入，单房间 `CanvasToolbar` 排版页不显示）。二次确认后复用 `store.deleteZones` 提交一次 `canvas/cart-transaction` 原子事务：按 `planZoneDeletion` 删除当前楼层全部 `zone` 与 `zoneId` 归属对象（家具、泡泡图、设施、通道/建筑标注、归属便签等）并清理关联购物车行，保留 `files` 平面图底图与参考图，`blank: true` 且 `mode: 'overview'`，写入一条 `atomicCart` 撤销快照；存在锁定空间时弹窗提示并拒绝，事务失败保留原画布/购物车/版本。不新增后端接口。详见 [SPACE-003](tasks/SPACE-003-toolbar-clear-all-spaces.md)。

2026-12-16 项目总览房间进度表为具备 EDIT 权限的成员提供逐行/复选框选择、当前筛选结果全选、取消与批量删除。删除复用 `office.deleteZones(ids)` 及画布/选品原子事务，不新增后端接口；项目、楼层、账号作用域或权限变化清空临时选择，失败保留选择并显示原因。房间名链接占满名称单元格，其他行内链接、按钮和输入控件不触发行选择；空间编辑入口固定在视口右下角。见 [PROJECT-008](tasks/PROJECT-008-overview-space-batch-actions.md)。

2026-12-16 空间核对右栏与单空间设计右栏支持指针和键盘拖宽，最小宽度分别为 200px/240px，上限均为视口宽度一半；设计侧栏在 1100px 及以下沿用窄屏布局。拖宽只影响 CSS 显示尺寸，不写业务数据，也不改变世界坐标或毫米几何。见 [UI-002](tasks/UI-002-canvas-panel-resize.md)。

2026-12-18 空间核对画布在选择工具下从空白处左键拖框，也可按住 Shift 从房间内拖框。直接拖动房间可移动。选框先裁剪到可见画布，再按同一相机变换与真实外轮廓计算相交，锁定房间跳过。隐藏房间轮廓时停止框选并清空选择，Esc 释放正在拖框的指针捕获。框选独立于右栏勾选。至少框选两个可操作空间时显示「批量删除」，删除复用 `office.deleteZones(ids)` 原子事务与一条撤销记录。见 [GEOM-010](tasks/GEOM-010-delete-spaces.md#pr-120-合并评审修复)。

空间拆分按当前画布列出需要清空的结构内容，弹窗打开后底层画布停止接收键盘操作。画布或清单变化时刷新明细并重新确认。清空和拆分在同一画布与购物车事务提交，撤销时受影响的旧共享选品行按原房间拆分并重绑家具。见 [GEOM-021](tasks/GEOM-021-space-geometry-content-guard.md#pr-125-合并与评审修复)。

2026-11-25 楼层级参考图（PROJECT-005）：`office_design_floor.reference_images` 为 **text 列**，存同一 `[{url, name}]` JSON 契约，由服务层 Jackson 序列化/解析（解析失败按空列表降级）。`PUT /api/v1/office/projects/{projectId}/floors/{floorId}/references` 整体替换（null/空列表即清空），使用共享参考图校验（≤10 张、仅本站 `/uploads/images/` 前缀、拒绝 `..`、名称 ≤200 字符），要求项目 EDIT 权限并核验楼层归属。前端项目总览页按楼层编辑（无 EDIT 权限不显示入口，后端仍独立鉴权），上传期间禁用重复上传和删除，保存期间禁用编辑；请求前固定项目/楼层 ID、按楼层记录保存状态，成功后回写原楼层缓存；画布工具栏「参考图」弹层只读展示当前楼层参考图。方案页展示“最近确认的楼层商品小计”，取最新 CONFIRMED 报价快照中当前楼层行小计合计（缺价行不计入、红色提示行数），且仅当报价行与页面商品按 productId+数量严格一致时展示。该比较不核验空间或布局版本，小计始终标为历史快照并显示报价版本和确认时间，不含项目级费用、不替代当前方案核价；演示数据不生成历史报价。见 [PROJECT-005](tasks/PROJECT-005-floor-reference-images.md)。

2026-11-28 楼层删除（WORKSPACE-007）：`DELETE /api/v1/office/projects/{projectId}/floors/{floorId}` 要求项目 EDIT 权限并核验楼层归属，项目仅剩一个楼层时拒绝（项目至少保留一个楼层）。删除在单事务内按子表→父表清理以楼层 ID 为 `project_id` 隔离键的全部数据：识别批次（`floor_plan_analysis` 及 `floor_plan_room`/`floor_plan_scene_revision`）、遗留空间链路（`floor_plan_document`→`page`→`source_scene` 与 `floor_plan_design_scene`→`operation_receipt`/`confirmation`/`calibration`/`design_revision`）、`office_canvas`、`office_cart`、`office_room_scheme`、`office_proposal_confirmation`（沿用 `resetProjectData` 惯例先置 `retired` 再硬删，解决其到 `office_design_floor` 的无级联 FK）、`office_render_preview`、`office_space_template`，最后删除 `office_design_floor` 行并审计 `FLOOR_DELETED`；历史报价单（`office_quotation`/`office_quotation_line` 快照）与 `image_assets`/`/uploads` 文件保留。前端删除立即执行（不并入设置弹窗保存批处理），删除激活楼层时重置画布并切换到同项目剩余楼层，清理该楼层 localStorage 草稿与 IndexedDB 图纸缓存。见 [WORKSPACE-007](tasks/WORKSPACE-007-floor-delete.md)。

2026-12-01 楼层删除先获取项目级锁和楼层工作区锁，再独占楼层行并收集待删除记录。创建识别批次、写回进度或结果和人工确认在数据库写入前获取楼层行的 `FOR KEY SHARE` 锁。等待后楼层已删除时拒绝新批次、终止迟到的写回。画布和购物车也在获取工作区锁后复核楼层存在。浏览器按现有 IndexedDB 主键范围清理当前账号与无账号的楼层旧缓存。

Office 系统管理员标记存于 `office_user.is_system_admin`，PostgreSQL 部分唯一索引限制最多一人。`/api/v1/office/admin/users` 提供现有账号的列表、状态管理、重置密码和删除，服务端逐请求校验管理员。工作区主号随工作区一并创建，经销商员工由所属主号开通，厂家业务员由系统管理员开通。账号停用或重置密码时会话立即失效，仍任项目负责人或工作区主号的账号不能直接删除。见 [AUTH-003](tasks/AUTH-003-user-admin.md) 和 [TENANT-004](tasks/TENANT-004-office-role-model.md)。

2026-12-11 [TENANT-009 录入员与两级系数](tasks/TENANT-009-data-entry-pricing.md) 更新下文旧版商品参考价及报价约定。独立 `DATA_ENTRY` 账号沿用来源工作区划分商品范围，普通员工录入标志不授予定价权。管理员的监管范围不包含任何项目计价参数。

2026-12-12 [TENANT-012 经销区乘除计价](tasks/TENANT-012-pricing-modes.md) 仅在 `office_workspace.pricing_mode` 保存经销商选定的方式。项目继承该方式，经销区与项目分别保存 `pricing_coefficient` 和 `pricing_version`。主号本人负责时直接采用经销区数值。主号接手或交出项目时，在同一事务内清空项目单独设置并递增项目计价版本。仅切换登录账号不触发交接。乘法使用倍数，除法使用毛利率小数。新区域未确认时沿用 ×1.2，项目暂不可单独设值。切换方式后在同一事务清空本区项目覆盖值，同方式下调整下限只更新经销区及其版本，项目原值和版本不变。读取时用 `greatest` 取本区下限与项目原值中的较高值，未设置时跟随本区。选品、预算及报价按相同的单价算法舍入到分，已确认快照不变。

[项目清单实时更新](tasks/TENANT-012-pricing-modes.md#清单实时更新) 使用 `GET /api/v1/office/projects/{projectId}/price-events` 建立 SSE 连接。项目、经销区调价以及主号交接恢复跟随时，Spring 在事务提交后按范围分发 `price-changed`。单实例内维护订阅，建连和发送前核验会话、本区身份和项目查看权。事件不携带任何计价数据。清单按当前账号和楼层重新读取商品，合并相邻事件，忽略过期响应。断线重连补查最新值，历史报价保持原快照。

`GET /api/v1/office/products` 无楼层时返回目录售价。指定 `floorId` 后，服务端先校验项目访问权，复制目录结果，再按项目和身份填写 `price`。经销区项目的 `projectPriced=true` 表示采用项目口径，缺价保持待补。内部人员看到出厂价乘生效系数，厂家业务员仅获取已选款的出厂价。业务员查询已选公共规格时，以项目所属区的公共库开关、绑定工厂和同款覆盖为准。本人独立浏览商品库时继续使用所属工厂范围。目录和详情优先使用规格售价，未设置时使用款式售价。画布读取及效果图快照去除选品旧价。经销区报价试算、确认与草稿导出由服务端重新取价和核对提交值，历史报价保留确认时的快照。

2026-12-29 PERF-005：`GET /api/v1/office/products?floorId={floorId}&selectedOnly=true` 先执行同一楼层 `READ` 权限校验；只按服务端画布选品和购物车规格返回当前有效商品及项目价格，不接受调用方传入待查商品 ID。商品规格批量接口缺失时按已选款式回退，不扫描全部商品变体。与规格加载共享授权范围和来源拦截。项目计价按款式去重，并发上限 8；上游出厂价不跨核价调用缓存。完整目录契约不变，见 [PERF-005](tasks/PERF-005-render-prices.md)。

[公共商品报价](tasks/TENANT-010-rsku-price-validity.md) 通过 `GET /api/v1/products/{rspuId}/rsku` 读取，目录缓存不复用出厂价。同一次核价按款式合并读取，在返回的同款同规格报价中，仅接受 `status=active`、`currencyCode=CNY`、已授权的正数金额，并按 `Asia/Shanghai` 当日校验 `effectiveFrom`、`effectiveTo` 的闭区间。日期格式为 `yyyy-MM-dd`，显式 `null` 表示该端无界。缺字段或值无效则剔除该行，合格记录取最低出厂价。无有效报价时保留选品和方案、预算待核价，确认和草稿导出被阻止。楼层清单跨日、恢复前台及重新进入时刷新价格，快照仅补商品资料。

2026-12-12 [PROJECT-006 项目动态与时间线](tasks/PROJECT-006-project-activity.md) 将业务里程碑保存在 `office_project_activity`，随项目保留。创建和分工变更由项目服务在事务内写入，阶段、图纸识别、方案和报价由各自的持久化状态采集。动态查询重新核对项目访问权及监管范围，按时间和事件 ID 分页，可使用上海时区自然日过滤。

2026-12-12 [TENANT-008 经销区只读监管](tasks/TENANT-008-dealer-oversight.md) 使用独立的 `GET /api/v1/office/admin/dealer-oversight` 系列接口。管理员按经销区查询人员和进度，展开项目时复核经销区类型与项目归属，读取客户需求和楼层方案确认情况并写入访问审计。监管不查询报价表，动态只返回基础及设计事件。旧授权接口已移除，`office_dealer_oversight` 历史数据不再参与权限判断。

2026-12-11 [TENANT-007 经销商小组与跨组协作](tasks/TENANT-007-dealer-teams.md) 新增 `office_dealer_team`、`office_dealer_team_member`、`office_project_team`。组长存于小组的 `leader_user_id`，延迟外键保证其属于本组。项目负责人仍由 `office_project_member.role = 'LEADER'` 指定。新指派小组时，在同一事务内锁定小组、校验版本、合并在用员工并写入项目成员。项目访问始终检查项目身份与授权，后续组员变化不触发项目同步。账号启停或删除使相关小组版本递增，项目旧页面需重新核对名单。项目列表批量读取关联小组，业务员不获取小组信息。

2026-12-10 [TENANT-006 项目成员与业务员可见范围](tasks/TENANT-006-project-members-and-sales.md) 取代下述早期规则中有关账号来源、跨区访问和成员管理位的约定。项目返回 `canAddMembers`、`canRemoveMembers`、`canGrantPermissions`。后端在事务内按实际身份校验名单差异，保留原关系的创建时间和添加人。厂家业务员访问项目同时要求 `office_dealer_salesperson` 和带查看权的项目成员关系。报价读取与历史导出采用相同的成本可见规则。

2026-11-06 工作区与经销商角色（TENANT-001，初版）：在全局角色与项目角色之间新增工作区（经销商）隔离层。`office_workspace(workspace_id, name, owner_user_id 唯一)` 一个经销商主号恰好一个工作区；`office_user.role` 增加第三档 `DEALER`（经销商主号），`office_user.workspace_id` 记录账号归属、`office_user.source` 预留来源标记（`DEALER_STAFF`/`FACTORY_SALES`，一期不参与鉴权）；`office_design_project.workspace_id` 使项目唯一归属一个工作区（旧项目为空，保持 PROJECT-004 纯成员判定，补录留待后续）。访问规则（仅 `rsdp.auth.enabled=true` 强制）：项目有工作区时访问者须为同工作区且具有对应权限的项目成员，或为该工作区主号；跨工作区成员关系写入拒绝、读取双重校验；创建项目仅限经销商主号，项目归属该主号拥有的工作区；`/users/assignable` 限定本工作区账号池。系统管理员经 `GET/POST /api/v1/office/admin/workspaces` 创建工作区+主号（单事务）；经销商主号经 `/api/v1/office/workspace/me|users` 开户（仅 USER 角色）。`office_audit_log` 记录成员替换（前后集合）、开户与建工作区，与业务写入同事务；成员移出按请求实时查库即时生效（含已登录会话）。经销商主号可停用（工作区/项目/账号保留、会话失效）但拥有工作区时拒绝删除。开发模式下项目/成员接口放行，经销商主号接口因无法解析归属明确报错。现有表中的项目授权、主号名额和已确认报价的字段级权限见 [TENANT-004](tasks/TENANT-004-office-role-model.md)。见 [TENANT-001](tasks/TENANT-001-workspace-roles.md)。

系统管理员项目巡查（TENANT-006）以 `office_user.is_system_admin` 判定。`accessibleProjectIds` 返回全部项目；`requireProjectRead` 与楼层 `READ` 放行；`can()` 仅授予 `READ` 与 `QUOTE_READ`。历史负责人关系也不授予项目阶段变更与成员写操作。项目列表用 `workspaceId`、`workspaceName`、`auditView` 支持工作区筛选和只读标识。已确认报价隐藏成本字段，巡查预算按项目所属工作区核验公共目录、同款覆盖和本地参考价。图纸及效果图文件由资产控制器按楼层 `READ` 提供，`/uploads` 静态目录仅保留参考图。管理员读取效果图详情时仅返回已存状态。详见 [TENANT-006](tasks/TENANT-006-admin-project-audit.md)。

2026-11-14 历史项目归属与账号隔离（TENANT-002）：本机旧 `OFFICE-PROJECT-001` 保留原项目/楼层 ID 和全部画布修订，补录为「示例经销商」工作区项目，`dealer1` 任负责人、`designer1` 任协作者；其他环境不得复用本机工作区 ID，需逐环境确认归属。前端项目列表只接受服务端真实项目，空列表显示空状态、失败显示错误，不再生成默认项目或请求默认画布。登录与退出在重置 Pinia 后按 Nuxt baseURL 完整跳转；认证开启时，项目选择、画布 localStorage、识别 sessionStorage、效果图待提交参数和 IndexedDB 文件记录均包含会话用户 ID，项目/画布初始化与保存响应同时校验用户作用域和楼层，过期响应不得覆盖新账号。旧未分账号的默认草稿仅由该项目负责人迁移一次；IndexedDB 旧原图按授权楼层读取并复制到当前用户记录键，不删除旧文件。认证关闭的开发模式保留原缓存键。见 [TENANT-002](tasks/TENANT-002-project-ownership-session-isolation.md)。

当前项目总览上传和 office_canvas.files_json 使用零或一张当前图纸；后端保存拒绝多文件。旧草稿恢复时优先选择与底图同名的文件，否则保留首个。更换文件只更新上传文件和二进制缓存、清除旧识别预览，不删除已保存几何或历史识别；见 [UPLOAD-001](tasks/UPLOAD-001-single-drawing.md)。

当前上传记录带 `drawingId`，同名同大小重传也会更新 ID。正式应用时将 `analysisId`、`analysisPageNumber`、`appliedAnalysisId` 写入 `files_json`。仅上传未识别图片时空间页显示本地底图并保留已有几何。同分析恢复只补来源，`appliedAnalysisId` 防止清空后的房间重填。旧图纸页地址重定向到同楼层总览。详见 [UPLOAD-002](tasks/UPLOAD-002-drawing-canvas-handoff.md) 和 [UPLOAD-006](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md)。

项目总览选择图片/PDF 后沿用原有本地接收，点击识别时调用 `/api/v1/floor-plan/analyze`，不再执行页面预检。空间主请求只返回空间、轮廓和房名，与独立房名定位并发；尺寸证据独立请求在空间草稿完成后补充当前 revision，不阻塞空间草稿，也不修改画布或自动比例。浏览器用会话、楼层和图纸 ID 绑定任务，通过 sessionStorage 续查。识别启动、查询和取消不写画布。在总览或画布应用结果时，先读取服务端最新的画布和选品，对照确认时的内容基线。发生变化时退出自动覆盖，重新展示当前房间及锁定状态并等待确认。事务以服务端快照构造新稿和撤销记录，保留楼层级对象。服务端在楼层写锁内校验修订、方案令牌、精确字符串 `canvasVersion` 和选品基线，同一修订里的另一笔画布写入也会使旧快照失效。

换图时在新图纸记录的 `previousDesignDrawing` 保存原设计图纸绑定，旧原图移入 IndexedDB 备份表。识别应用按确认的快照保存旧房间、家具、选品及图纸绑定，撤销时一并恢复。描摹稿需先确认替换，再通过相同事务应用结果，撤销时恢复 `trace`。详见 [UPLOAD-007](tasks/UPLOAD-007-overwrite-zones-on-recognition.md#2026-12-21-pr-123-复审修复)。


图片描摹稿在当前 `ProjectFile.trace` 保存版本、底图、坐标范围、Y 轴方向与毫米比例。已识别图纸使用其既有预览范围及楼层资产地址。未识别位图使用有大小上限的光栅预览。恢复楼层时依据保存的图纸记录重建底图，旧识别任务的 URL 不触发替换。替换草稿核对楼层和上一个画布修订。清空旧方案时，服务端在同一事务保存画布和删除该楼层选品。旧图纸识别页的描摹入口已随 [UPLOAD-006](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md) 下线，既有 `ProjectFile.trace` 数据与恢复兼容保留。见 [UPLOAD-003](tasks/UPLOAD-003-drawing-workbench-redesign.md)。

识别上传的历史参数 `projectId` 必须传当前楼层 ID。认证开启时，后端先从楼层查所属项目，再按画布接口的规则检查访问权限。读取识别结果、确认空间及尺寸标定按分析记录对应的楼层鉴权。识别后台任务使用提交时已保存的分析记录执行。

RECOG-016 允许图片/PDF 按任务选择 Qwen4-Max、Gemini 4 Neon 或 GPT-6.2 Sol。Qwen4-Max 使用百炼，Gemini 和 GPT 使用共用中转站。主请求、独立房名定位、尺寸读取和功能分区使用所选模型对应的连接。标准图缓存与墙线核查为三种模型共用。原始结果保存模型、网关、请求 ID 与响应声明的模型版本。见 [RECOG-016](tasks/RECOG-016-drawing-model-selection.md)。

任务池 2 个线程/8 个等待位，独立模型池 4 个线程/8 个等待位，满载明确失败。当前后台队列限单 Java 实例；进程重启时，启动扫描将遗留后台任务标为失败并保留底图，需要重新发起。标准 PNG 缓存按源 SHA256、页码、最长边、PDF DPI 和转换版本隔离，30 分钟 TTL、最多 8 项/64 MiB LRU；同键转换合并，不缓存 AI 或人工几何。详见 [RECOG-007](tasks/RECOG-007-progressive-recognition.md)。

所有关联使用稳定 ID。文件名、数组下标、可修改的房间名称不能作为唯一关联键。
重识别生成新的识别版本；以映射/比较方式处理用户编辑，不沿用序号误配空间。
当前兼容导入会通过分析详情的 `imageSha256` / `designCorrections` 继承同项目、同标准底图、唯一同名的人工轮廓；原始 `rooms` / `sourcePolygon` 与新来源版本保留，毫米稿还原为来源像素后再应用到新设计副本。`contourGrounded` 记录独立房名定位和封闭墙线证据；不代表人工确认或比例确认。对已有墙线证据的房间，历史框需与来源边界双向接近（来源像素距离容差 10），仅重叠不足以自动套用，拒绝时非阻断提示并保留历史。当前草稿可显式恢复当前分析的 `sourcePolygon`，以已有比例换算、按原几何编辑路径使排版失效并支持撤销，不重新识别、不替换来源。见 [RECOG-005](tasks/RECOG-005-label-grounding-and-correction-reuse.md)、[RECOG-009](tasks/RECOG-009-contour-history-and-partitions.md)。

V5 增加由实心柱/长实墙支撑的细双线结构网络，按提取到的粗细线占比保留不同墙图的处理路径。同名文字与候选在数量一致时做一一最小代价匹配，不再要求错误多边形先包含房名；最终仍核验封闭区域和其他房名归属。启用校正时，未获 `contourGrounded` 的结果逐空间降为 low 并附 `ROOM_CONTOUR_UNVERIFIED`，原始模型自报置信保留。此证据不涵盖开放功能分界，不能等同于全图质量通过，见 [RECOG-008](tasks/RECOG-008-thin-partitions-and-repeated-labels.md)。
V6 在未恢复空间上补查相连弱线，并以至少三个结构房间的一致图上面积文字核对相对面积。完整隔间碎片满足四边支撑、覆盖率、面积、独占房名及不交叠条件后才合并为墙内轮廓；方法证据分别记录，弱路径保持 mid。面积文字不生成毫米比例，缺少证据仍保留低置信候选；开放功能分界没有因此解决，见 [RECOG-009](tasks/RECOG-009-contour-history-and-partitions.md)。
V7 的独立房名匹配不再被越界/损坏的初稿连带禁用；有限初稿位置只提供分配成本，不成为最终几何。无效或漏列的开放办公候选可由结构地面追踪补回：排除已获得墙线证据的房间和其他房名触及的独占区域，拒绝页面泄漏、其他房名/已恢复房间冲突；不直接截断越界矩形。`openSpaceRecovery` 独立记录种子来源与估计恢复，保持 low / contourGrounded=false，不计作封闭墙线接受数、比例确认或人工确认。已有有效开放候选不强制重写，功能分界仍需复核，见 [RECOG-010](tasks/RECOG-010-missing-open-office.md)。
RECOG-014 恢复混合识别：Qwen 主请求输出房间/功能区清单、初始 polygon 和独立的文字紧框 labelBbox；后端在同一标准底图上用墙网保守核查，可靠时替换，否则保留低置信度初始轮廓供复核。墙线掩码直接由 Java 结构线规则生成，来源为 contourRefinement.wallMaskSource=STRUCTURAL_PIXEL_MASK，阶段为 STRUCTURAL_WALL_MASK；已移除外部分割服务接入及其可用性字段。labels-only 响应仍兼容，缺少轮廓且无法墙网补救的语义进入 unresolvedSpaces；仅此协议继续保守扫描未命名墙网，混合候选不追加无名碎片替代清单。房间几何与文字框不能混用，原始输出与设计副本隔离，未知比例不自动确认。见 [RECOG-014](tasks/RECOG-014-space-completeness-recovery.md)。
RECOG-013 在主请求增加文字紧框，按位置补齐独立定位缺失；原始主/独立响应与合并定位分开保存，文字框不作为房间边界。主请求补位的墙线轮廓保持 low / contourGrounded=false，内部 wallRegionVerified 仅用于避免已获得墙网的空间被开放区重复覆盖。同名组改为带缺失位的一一部分匹配，不要求两路数量相同；新语义流程额外扫描所有保守封闭连通区域，未归属部分以 low 未命名候选返回，不为文字缺失猜名称或比例，见 [RECOG-013](tasks/RECOG-013-recognition-pipeline-recovery.md)。
服务使用 `sceneVersion` 等不同名称时，适配层注明它是契约版本还是业务修订，不能与编辑修订号混用。

## 3. 坐标和单位

### 单一世界坐标

- 设计场景的真实几何、家具位置、占地和净距统一保存为毫米；显示层可将其格式化为米/厘米。
- 画布一次性测距使用毫米世界坐标。家具目标直接读取 `furnitureFootprintRings`，对旋转、镜像后的各占地环求最近点，画布平移、缩放及旋转视图只影响显示。详见 [PR #84 合并验证](bug-records/BUG-084-measurement-review.md#2026-12-16-合并与斜转家具净距复验)。
- PDF/PNG 的原始像素轮廓保留在原始场景，未校准前标为来源坐标；确认比例后才进入可靠毫米几何。
- 建议目标世界坐标：右为 X 正方向、上为 Y 正方向，旋转角使用度；来源方向不同的转换记录在适配层。
- 本轮 Spatial 目标协议固定上述世界方向；标准底图以左上原点、Y 向下的像素坐标保存。未校准编辑稿使用显式 `SOURCE_PAGE` 框架，校准后整稿转换为 `WORLD_MM`，不能混用。
- 明确单位来源与确认状态；响应 `units=mm` 不代表文件原始单位已可靠确认。
- 房间轮廓沿墙内侧；墙厚形成的相邻房间间隔合法，只对明确登记的无墙共边分区检查裂缝。
- 净地面面积从有效多边形扣除孔洞与永久实心障碍并集计算，不重复扣除；普通禁放区不扣净面积。平方毫米除以 1,000,000 转为平方米。
- 包围盒用于选择/导航/加速计算，不能代替真实多边形或净面积。

### 世界、底图和视图变换

概念变换：`screenPoint = viewportTransform × worldPoint`；编辑指针用同一变换的逆变换回到世界坐标。
Y 轴方向、平移、缩放、旋转使用明确可逆变换处理，不能各组件独立猜测比例。
底图保留 `imagePixelToWorld` 变换或等效范围/尺寸信息；与房间共用世界坐标后再通过同一视图变换显示。
不得仅按房间集合重新计算一种尺度，再按预览图计算另一种尺度。

### 校准与修改尺寸

校准：用户选择图纸上的参考线段并输入实际长度，得到该来源图/页的像素到毫米比例；只影响明确依赖当前底图的空间。
自动候选：尺寸请求独立于空间主请求，优先定位外围尺寸长线、裁图转录完整标注；不足时用标准图及四边放大图读取端点。后端从标注和像素跨度计算比例，至少两条独立一致参考及严格多数，当前相对偏差阈值为 3%（本轮策略）；无明确单位需显示假设。候选与确认分开，用户确认时重验版本、图像哈希、报告及单位，客户端不能提交任意比例。后台尺寸补充只在空间草稿 READY 后写入当前 revision 的 raw_result，CAS 失败或哈希不一致即丢弃；报告/确认读取均不改 rooms、来源单位或设计几何。
`/api/v1/floor-plan/{id}/dimension-calibration` 提供读取校验，`/recognize` 和 `/confirm` 提供重读与确认；详情见 [RECOG-003](tasks/RECOG-003-dimension-calibration.md)。前端核对页自 2026-10-21 起不再展示自动校准面板，统一以两点校准应用绝对来源比例比值，保留设计编辑并使全空间/排版确认失效；复核确认凭据随几何失效，需重新确认后才能进入排版。已保存空间携带 sourceAnalysisId/sourceAnalysisRevision，同版本恢复时只补回来源元数据；版本不一致保留编辑并提示，不能静默替换底图。
修改尺寸：用户改变一个设计空间的世界几何；视图比例不变，相邻空间不自动整体缩放。
空间归属：`ZoneObject.calibrationDrawingId` 记录其坐标校准所依赖的稳定底图 ID；缺失表示独立几何。校准只调整当前底图校准组，换入新底图不迁移旧空间归属，旧数据仅在来源分析与当前底图明确匹配时保守回退。当前底图空间只在实际比例变化时换算并失效确认；仅补归属或同比例重复应用不改几何、不失效确认。合并/剔除仅在所有来源同属一张底图时继承，混合来源保持独立。见 [GEOM-024](tasks/GEOM-024-calibration-drawing-provenance.md)。
原始底图作为对照保留，设计副本变化不能冒充原始识别结果。

首期矩形修改宽深默认固定局部左下角并显示锚点，用户可以切换；沿矩形局部轴更新对应顶点。
异形空间首期以顶点/边界和选中边长度编辑为主；整体轴向缩放须显式预览，禁止简单替换成矩形。
稳定顶点 ID 与持久局部轴防止重排顶点后宽深互换；边长自由/正交局部模式按几何附件明确固定点和传播顶点。
邻接关系不自动移动邻室。进入单个房间要求该空间完成复核。跨空间重叠超过 max(0.01 mm², 较小空间面积 × 1%) 时展示提示，用户可继续当前房间的家具排版。

空间复核凭据通过 `confirmSource` 区分 `SYSTEM_AUTO` 和 `MANUAL`。有效系统凭据可通过排版门禁，校准、几何编辑和进入排版的自动核验使用系统来源。显式人工确认可升级既有系统凭据。前端在同一楼层下串行处理保存与复核，回填前核对账号、方案和画布修订。见 [FLOW-004](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-14-pr-87-空间着色与自动复核)。
面积等派生值由几何推导，不能分别维护一套人工面积与一套未更新的几何并都声称为当前值。

## 4. 空间契约要点

| 字段含义（目标） | 用途 |
| --- | --- |
| `spaceId / parentSpaceId` | 稳定空间标识，区分建筑房间及内部功能分区 |
| `sourceAssetId / sourcePageId / recognitionRunId / sourceRoomId` | 对应原图、页、识别批次和来源空间 |
| `sourceGeometry / designGeometry` | 原始识别与可编辑几何，保留轮廓/孔洞，不覆盖来源 |
| `unitResolution / calibration` | 单位、比例依据、确认状态和校准记录 |
| `geometryRevision / requirementRevision / confirmedRevision` | 几何、用途/归属/障碍/质量等确认条件版本；confirmedRevision 指已确认的需求版本 |
| `qualityIssues / reviewDisposition` | 识别不足、人工复核和处理记录 |
| `worldBounds / underlayTransform` | 各层位置与底图对齐依据 |

导入命名空间和未命名空间。CAD 已解析出的门窗、墙体和家具候选按实际能力保留；尚未解析出的内容明确标为未知，不能伪造为空来声称完整。
既有家具候选与新设计 `Placement` 分开，用户确认复用后才成为设计排版。

空间删除、需要清空内容的几何修改及其撤销和重做调用 `PUT /api/v1/office/projects/{projectId}/canvas/cart-transaction`。路径中的 `projectId` 沿用楼层 ID。请求携带目标画布、提交前的选品行和目标选品行。服务端在同一楼层写锁及事务内校验 EDIT 权限、画布基准版本、方案令牌与选品清单，再写入画布、调整选品并使旧方案确认失效。返回新画布版本、方案令牌和选品清单后，前端才更新画布和历史记录。几何校验通过后，在临时副本上同时生成新几何与清空结果，两者随同一请求提交并共用一条撤销历史。提交失败时，原画布、选品与历史保持不变，切换楼层也不会保存失败的几何修改。撤销恢复房间时，服务端使用同楼层已保存的复核凭据，并重新比对毫米几何。见 [GEOM-010](tasks/GEOM-010-delete-spaces.md#2026-12-16-pr-108-原子删除与共享选品修复) 与 [GEOM-021](tasks/GEOM-021-space-geometry-content-guard.md)。

房间家具粘贴使用同一画布与清单事务。服务端按当前目录核验新绑定的规格，已失效的规格从副本和新增清单数量中剔除，家具仍保存。已有历史引用保留，撤销和重做可恢复同一楼层曾保存的家具、房间、规格与清单行绑定。柱形剔除先检查柱形与房间是否有面积交集，涉及锁定房间时整批放弃。见 [LAYOUT-058](tasks/LAYOUT-058-room-context-actions.md#pr-116-合并评审修复)。

## 4.1 空间模板（当前实现）

`SpaceTemplate` 独立于识别源和可编辑画布，使用现有 `SpatialSceneSnapshot` 1.2 保存毫米空间、来源分析 ID/版本、画布修订、比例、派生面积及层可用性。`office_space_template` 仅提供创建/列表/读取，无原地覆盖更新；重生成创建新 ID，旧模板保留。面积从几何与孔洞/实心障碍并集重新计算，汇总为各空间面积合计（不等于重叠房间的地面并集）。

接口：`POST/GET /api/v1/office/projects/{projectId}/space-templates` 和 `GET /.../space-templates/{templateId}`。保存以 clientChangeId 幂等、内容哈希拒绝同 ID 异内容，查询限制项目；不要求人工逐空间确认。应用启动由 `SchemaInitializer` 自动执行空间场景与空间模板迁移，见 [GEOM-004](tasks/GEOM-004-space-template.md)。

当前工作台可生成彩色 SVG 模板预览、保存/读取/导出 JSON，并以模板创建可撤销布局副本。编辑后的几何/名称/用途与模板比较，提示模板过期；排版单元记录 spaceTemplateId/templateSpaceId。直接进入布局自动捕获本地快照，本地与数据库保存状态区分。使用模板后移除旧识别地址，防止刷新重导入原图覆盖模板副本。

空间模板在快照中分别保留标准用途 `category`、可选展示分类 `displayCategory`、分类基色 `displayCategoryColor` 和分类代次 `displayCategoryGeneration`。历史模板缺展示字段时沿用标准用途和默认配色。纯展示改动使当前模板待更新，空间复核与家具排版确认按实际标准用途和几何变化失效。

项目自定义展示分类按项目和分类名称登记在 `office_space_category_rule`。项目各楼层共享分类，历史画布中在用的自定义分类也可作为候选。删除分类会更换代次，当前画布的读写按可用状态和代次清除失效的展示字段，保留标准用途与历史快照。同名重建后，显式选用新分类的房间保存新代次。

旧草稿和空间模板的 `spaceCategory` 与 `spaceCategoryGeneration` 在读取时转换为当前展示分类和代次。已有展示分类优先，模板和画布历史数据保持原文。楼层候选兼容两种字段，新建分类仍使用空代次。

此功能不等于已迁移完整 DesignScene 写队列或建筑约束排版：模板可保留孔洞/建筑层，但兼容 Office Canvas 不能处理这些层时明确阻止使用，不静默丢弃。当前实际编辑稿只含房间轮廓，未提取层仍为 UNKNOWN。完整布局几何/推荐/方案确认快照依既定任务推进。

## 5. 排版、商品与效果图契约

2026-10-15 新增用户明确要求的单空间二维**概念效果预览**，作为排版后的辅助入口，允许未确认排版/未选商品，不替代下述正式方案效果图契约。
后端以保存画布中的空间和家具投影生成不可变 `CONCEPT_PREVIEW` 快照与 PNG 参考图，调用 Qwen-Image-3.0 原生异步接口；独立 `office_render_preview` 表和本地图片目录保存结果。
前后端比较当前空间的轮廓、家具位置/尺寸/旋转、商品与目录快照，旧图标记历史，不写回当前画布；仅视图和其他空间变化不影响此预览。
接口、配置、幂等、失败恢复与预览页轮询的时限见 [生图配置](render-configuration.md)。楼层确认后的效果图继续使用此任务管线，详见 [FLOW-007](tasks/FLOW-007-product-scheme.md)。

2026-12-04 [MiniMax H3 接入](tasks/RENDER-015-minimax-h3-image.md) 复用不可变的排版和选品快照。MiniMax 图片编辑请求由独立后台线程执行，PNG 保存后将同一预览记录更新为成功，视觉核对再补写结果。任务按实际模型记录。百炼历史任务继续通过原任务 ID 查询。

产品画布的页内效果预览使用 `view=AUTO`，模型依据空间用途和可选补充偏好决定材质、配色与光照。`gemini-nano-banana-3` 与 MiniMax H3 的常规任务以立体场景图约束机位，Qwen 的自动构图由模型选择机位。自动模式沿用画面核对。历史固定投影任务继续使用中心偏移和 IoU 指标。

[RENDER-025](tasks/RENDER-025-image-protocols.md) 延续 [RENDER-024](tasks/RENDER-024-image-model-instances.md) 的独立实例。`rsdp.render` 按 `dashscope`、`minimax`、`open-ai` 分组。每种协议的 Factory 按列表项创建独立 `RenderImageModel`，注册表以全局唯一的 `model-id` 索引。模型绑定上游名称、地址、凭据与能力，业务层显式选 ID，生成请求只传参考图、提示词和参数。`dashscope` 提交远程任务并轮询，`open-ai`、`minimax` 在本地后台执行同步请求。统一结果经图片校验后落盘并补写审核。

[RENDER-026](tasks/RENDER-026-shared-render-scheduler.md) 将本地后台执行从模型移至单 JVM 共享的 `RenderTaskScheduler`。预约与领取均持久化在原任务快照中；调度器只保留标识和生成参数，领取时锁定任务行，提交前按 `generationImages` 顺序读取并核验文件摘要。排队超时和执行租约分开计算，排队与执行均为 `SUBMITTING`。等待队列不跨进程恢复，不自动重发。详见[后台生图调度](render-configuration.md#后台生图调度)。

[RENDER-028](tasks/RENDER-028-generation-policy.md) 将协议执行方式与模型能力分开。Factory 声明 `LOCAL_SYNC` 或 `REMOTE_ASYNC`，以及是否支持延期下载；每次成功结果按实际内容区分内联 PNG 和远程 URL。目录和快照的 `capabilities.background` 由执行方式派生，兼容前端和历史审核，不用于调度。`RenderGenerationPolicy` 在幂等核对后按模型能力计算保留排版、固定机位、软装、提示词及参考图模式，生成实验清单。协议请求只接收图片、提示词和 `GenerationParameters(promptExtend, seed)`，不依赖业务实验参数。

[RENDER-030](tasks/RENDER-030-unified-prompt-compiler.md) 在 `Plan` 上确定唯一内部 `RenderPromptMode`，不改变请求中的实验模式。`RenderGenerationImages` 按实际提交顺序派生字节、清单和编号；每张商品板携带自己的有序商品组。事实模块负责场景与商品数据，`RenderPromptCompiler.compile(RenderPromptContext)` 统一组装文本、应用工厂声明的 `PromptProtocol` 并检查最终长度。静态提示词位于 `resources/prompts/render/`；带键动态片段由 `PromptBundle` 从 `render-text.properties` 读取，内部仍通过 `PromptResources` 以 UTF-8 加载，Java 只填充业务变量。`RenderPreviewService` 在入库前保存编译结果，提交时从任务读取正向及可选负向文本，协议层按原生字段发送，不改写。私有存储及历史边界见[提示词保存](render-configuration.md#提示词编译与保存)。

[RENDER-027](tasks/RENDER-027-openai-download-recovery.md) 的下载恢复仅用于支持延期下载的本地同步协议返回的 URL（当前为 OpenAI）。`RenderPreviewDownloads` 先提交 `DOWNLOAD_PENDING` 和私有结果地址，再领取 `DOWNLOADING`。成员详情查询可按退避时间重新领取，不调用供应商提交或远程任务查询。事务外下载到令牌命名的临时文件；行锁内核验令牌和租约后发布 PNG，提交 `SUCCEEDED` 后才审核。始终沿用原任务、模型路由和设计快照。详见[下载恢复规则](render-configuration.md#openai-结果补下载)。

`OpenAiImageClient` 处理兼容中转请求、鉴权和解析，通过 `RenderImageHttpClient` 限制 HTTP 请求和响应，通过 `RenderImageCodec` 校验及转换图片。下载由实例提供域名规则，`RenderPreviewFiles` 不持有供应商凭据。默认 Nano Banana 走 OpenAI 兼容中转，不是 Google Gemini 原生协议。

任务记录保存模型 ID 和提交地址，快照保存 `modelOption`、`modelRoute.format` 和 `modelRoute.modelName`，不保存密钥。轮询核对地址、格式和实际请求名；旧快照缺少请求名时按原 ID 校验，兼容旧字段 `protocol`。已停用协议的任务不再轮询，已保存的效果图继续读取。配置变化不会触发自动重发。详见[迁移说明](render-configuration.md#后端配置)。

`gemini-nano-banana-3` 和 MiniMax H3 可用同一固定机位导出的装修底图生成效果图。Three.js 从保存场景放置可用软装，后端验证画布及方案快照、PNG 和机位，复用任务表、轮询与图片文件。单图模式只向模型发送底图与短提示词。「装修底图＋已选商品」依次发送装修底图、同机位家具编号图和商品板。Gemini 追加带 F 编号和使用朝向的平面核对图，MiniMax 的平面图仅用于核对。质量检查按固定机位检查实例位置及款式。任务记录包含装修设置、实际发送输入图的摘要、机位及用于软装避让的布置区。正式方案入口也保留方案快照校验。详见 [RENDER-021](tasks/RENDER-021-decor-render.md) 和 [RENDER-031](tasks/RENDER-031-decor-orientation.md)。

生图准备按房间快照的 `rspuId` 和规格 ID 核验已选商品。同一规格合并一次读取。公共规格的有效核验缓存为 30 秒，工作区的公共库权限及同款覆盖按请求核对，本地规格实时查询。商品名称等显示内容沿用快照，公共主图在绑定提交后后台预取，缓存中的参考图经已选规格校验后用于生成。详见 [RENDER-020](tasks/RENDER-020-selected-product-input-cache.md)。

效果图的立体结构参考按保存的空间多边形围合完整墙面。近侧墙以全高半透明绘制，门窗洞口使用同一墙段的标注位置和宽度。超过贴墙容差的标注记为未解析。墙高、窗台高和门窗高均为渲染示意值。

Qwen「保留排版」保存固定机位、桌面分缝和实例定位图。逐件结构审核先从成图独立提取证据，再和保存的家具实例核对，固定机位可一对一匹配。未通过时展示原 3D 家具几何经整体配色的预览，保留 Qwen 原图及审核结果。详见 [RENDER-022](tasks/RENDER-022-qwen-preserve-layout.md)。

MiniMax 常规请求由浏览器用 Three.js 共用几何在独立场景中导出 1536 × 1024 PNG，绘制时使用固定机位与已保存的布局。后端校验 PNG、固定投影范围、布局修订、正式方案和商品绑定，保存图片与哈希，按相同投影生成审核编号。图像属于视觉参考，业务事实从服务端保存的快照计算。没有浏览器参考图时使用后端简化导视图。

新的实例级场景保存在 `snapshot_json.renderProductReferences.spatialControl`。它记录布局修订、稳定实例 ID、F/P 显示编号、世界毫米位置与占地、精确转角、选品状态、建筑几何和相机投影。商品板与提示词以实例绑定为准，排列分组只描述几何。该场景是内部输入协议，MiniMax 常规任务收到生成的参考图和简短提示词。

家具布局单元先保存 `placementId`、`spaceId`、类型、需求宽深/高度、位置、旋转和占地轮廓。

编辑器按局部坐标先镜像后旋转，家具占地、椅子活动区、白模和效果图参考沿用相同的朝向。复制、粘贴和镜像在写入草稿前校验已保存通道，与确认排版共用首排豁免与通道净距口径。剪贴板只在当前会话和来源空间内使用，副本重新生成实例 ID，确认后再选品。见 [PR #91 合并修复](tasks/LAYOUT-054-furniture-validation-door-wall.md#2026-12-14-pr-91-合并修复)。
推荐前允许 `productId/variantId` 为空；推荐后另建选择映射，不能把商品 ID 当作布局单元 ID。
需求尺寸与实际商品尺寸分开记录，不能修改真实商品尺寸以迎合排版。

布局依赖场景/空间几何版本；推荐依赖已确认布局版本与商品可用性；
方案快照包含空间、排版、商品和变体等选择信息，效果图依赖该快照。价格由报价快照保存，单独调价不使空间方案失效。

[RENDER-039](tasks/RENDER-039-background-decor.md)：单图软装和装修选品从点击到服务端受理由应用级 Pinia 任务托管，绑定会话、楼层、空间和用途。保存画布与 Three.js 导出并行，后端按目标空间、有效可见避让区毫米多边形和正式确认校验。任务先存原始装修底图与快照，再在共享调度器内按原账号准备参考图、编译提示词。收费前重新核对商品、权限、设计和确认版本，锁定任务后一次写入最终提示词和图像清单；提交后的变更只将旧结果标记为历史。新版软装详情只读，由后台扫描推进远程查询与补下载。接口、租约及重启边界见[生图配置](render-configuration.md#软装后台任务)。
回包带输入版本，收到结果时比较当前版本；过期结果进入历史，不覆盖当前编辑状态。

当前公有库商品通过 RSDP 授权账号建档，单条录入与 Excel 新建均由 RSDP 保存。Office 通过目录读取角色获得授权商品，保留旧录入页面跳转和历史批次查询。旧商品下架后退出新推荐，现有方案保留选择快照，方案确认时再校验可用性。

正式商品图片向量由 RSDP 管理，向量以图片内容版本和编码配置为有效条件。管理接口可查看在售覆盖、回填或提交重建。Office 商品库已接入同一索引的文字描述与参考图搜索。Office 应用现有筛选，RSDP 复核候选商品权限并评分。商品可见性、尺寸、价格和规格可用性仍由业务目录验证。详见 [CAT-013](tasks/CAT-013-product-image-vectors.md) 和 [CAT-014](tasks/CAT-014-office-semantic-search.md)。

Office 本地商品、规格和图片表沿用 RSDP 的款式与变体模型及毫米尺寸口径。Office 本地保存时同事务记录待发送数据，由后台向已配置的接入端自动推送。RSDP 每次录入或导入建立一张审核单，按商品保存候选和审核决定。每个获准商品独立写入正式主档、变体和来源映射。现有共享目录仍以 RSDP 正式主档为准。表结构、来源、版本和接口权限见 [INTEG-003](tasks/INTEG-003-office-product-review.md)。

Office 本地商品图片使用本库的 `office_product_image_embedding`。保存后的图片由后台自动编码进入 pgvector；所有经销商工作区共用经销商来源的有效商品和图片，工厂工作区只查本区。查询 ID 继续绑定用户及其工作区，支持公共库关闭后的搜款。模型、部署及验证见 [CAT-015](tasks/CAT-015-office-local-product-vectors.md)、[CAT-024](tasks/CAT-024-shared-dealer-catalog.md)。

`/api/v1/office/admin/local-products` 提供商品管理的只读接口。列表、详情、图片和 Excel 批次均校验系统管理员会话和显式选择的工作区。批次详情读取 `office_product_outbox` 的投递状态和审核单回执号；已接收表示 RSDP 收到数据，逐商品审核结论在 RSDP 查看。见 [INTEG-003](tasks/INTEG-003-office-product-review.md#office-系统管理员查看本地商品)。

统一商品库 `/api/v1/products/browse` 从会话确定本地读取范围。`LocalCatalogReader.Scope` 与 `LocalProductVisibility` 统一覆盖列表、搜索、计数、分类、颜色、图片、规格和推荐：经销商共享，工厂独立，系统管理员可读全部。管理员显式选择工作区的管理入口仍严格按录入来源只读查询。公共同款覆盖集合按可读来源合并已启用的确认关联，在分页和计数前排除同款。见 [CAT-016](tasks/CAT-016-local-overlap-and-quotation.md#系统管理员的统一商品库)、[CAT-024](tasks/CAT-024-shared-dealer-catalog.md)。

排版选品按当前会话的商品库范围读取本地有效规格，商品引用沿用 `OFFICE-LOCAL-<productId>`，选品使用带同一前缀的规格引用。共享不改变历史商品引用，项目和画布权限继续独立核验。授权公共目录继续按现有开关读取。经销区项目的方案金额使用项目单价，缺价可保存方案草稿。详见 [RECOMMEND-005](tasks/RECOMMEND-005-local-product-selection.md)、[CAT-024](tasks/CAT-024-shared-dealer-catalog.md)。

本地商品列表的 `search` 按名称、厂内型号和厂内编码规范化召回，分页行返回主图 ID，图片内容由单独接口读取。列表、详情、图片和普通商品库浏览使用相同商品范围与 [CAT-017](tasks/CAT-017-office-local-keyword-search.md) 召回规则。响应中的 `canWrite` 供界面显示操作，保存仍独立核验当前账号维护权及商品版本。

Office 前端的通用业务请求在已知当前账号时携带 `X-Office-Expected-User`。认证过滤器以 Cookie 校验出的账号为准，两者不一致时在进入业务处理前返回 HTTP 409。没有该请求头的兼容客户端仍走已有鉴权与业务权限校验。跨标签页会话通知触发重新核对，期间暂停写入。同账号确认后保留当前表单。见 [CAT-023](tasks/CAT-023-local-product-shelf.md#2026-12-14-pr-75-合并复核)。

Office 本地商品以 `office_product.shelf_status` 保存 `on/off`，新建默认为 `on`；编辑保留原状态。`PUT /api/v1/office/local-products/shelf` 对当前账号可维护的商品库开放，按批次幂等和商品 revision 整批核验。商品保存、上下架、删除、同步和工作区类型切换共用目录事务锁，保护跨经销商型号唯一与访问范围；实际变更写回商品来源工作区。跨来源编辑按来源的供应厂绑定生成投递批次，保留真实编辑人和调用方回执。下架规格退出新选品和当前核价，历史画布与确认快照保留，管理员管理入口仍只读。

`DELETE /api/v1/office/local-products/{productId}` 只允许永久删除已下架商品，清理本地商品、规格和图片并写审计，不修改公共主库或历史方案。已建立同步关系的商品在 `office_product_sync_state.deleted_at` 保留删除标记，`needsSync` 与 `apply` 均拒绝自动回导。保存、上下架、删除与商品同步使用同一工作区事务锁；保存 UPDATE 同时按 revision 作条件更新。相关迁移及已知报价确认并发窗口见 [CAT-023](tasks/CAT-023-local-product-shelf.md)。

本地规格使用可选的 `referencePrice` 表示售价，`factoryPrice` 表示出厂价，单位为人民币元。后者仅在专职录入员的资料维护接口返回。列表按有效规格返回 `minReferencePrice` 和 `multipleVariants`。规格未录入售价时保留空值，RSDP 公共销售价独立维护。

排版选品按当前会话工作区读取本地有效规格，商品引用沿用 `OFFICE-LOCAL-<productId>`，选品使用带同一前缀的规格引用。授权公共目录继续按现有开关读取。经销区项目的方案金额使用项目单价，缺价可保存方案草稿。详见 [RECOMMEND-005](tasks/RECOMMEND-005-local-product-selection.md)。

专职录入员的 Office Excel 预览和模板分别提供「售价（元）」与「出厂价（元）」，旧模板的参考价仍归到售价。供应商表结合连续的中英文表头判断价格用途，唯一的通用价格列可在明确区分出厂价时自动取用。含义不明时可用 `REFERENCE_PRICE`、`FACTORY_PRICE` 分别指定用途。供应商预览 `variantEvidence[].referencePriceCell` 和 `factoryPriceCell` 返回可空的原表定位。金额沿用规格保存接口的校验和权限。

供应商预览材质按「原表材质列 → 当前规格说明 → 当前规格图片文字 → 有证据的视觉部分」处理。原表合并材质仅在实际合并区域读取，不向其他行下填。`variantEvidence` 保留 materialText、imageKeys 和 specificationCell；说明内带规格名/尺寸的分句按当前规格过滤。等价名称在 Office 材质模块归一，MDF 与中纤板归为中密度纤维板，不将木皮或颗粒板归为实木；原文仍保留在证据中。

材质识别提示词独立位于 `backend/src/main/resources/prompts/products/workbook-material-recognition.txt`，通过 `PromptResources` 从 classpath 以 UTF-8 读取并随 JAR 打包；缺失或空白时明确失败。商品服务只组织输入、调用链及证据校验，不内嵌提示词。

`POST /api/v1/office/local-products/excel-product-material-suggestion` 追加当前品类、规格名、尺寸、颜色及原材质列。后端先单独提取说明文字，再在无文字材质结果时回退图片；每词须有可核对证据、当前规格归属及高置信度，文字类证据要求原文连续引用。SOURCE_TEXT/IMAGE_TEXT/IMAGE_ESTIMATE/UNKNOWN 分开记录，新增 requiresReview 表达组成不完整或仍不确定；原表材质未注明时有图片即进入 AI 图片链路，文字步骤失败也不截断图片回退；模型有高置信度证据且主要材质大类完整时可自动补入并进入可导入，不再因纯视觉一律待核对。具体供应基材仍不能仅凭图像确认。前端多规格无行级绑定时不使用同款首图推断所有变体。接口权限和图片预览归属仍由后端检查。

品类确认后材质自动后台核对，最多两个规格请求并行，不锁住编辑。原表说明的初步提取即使非空仍核对完整组成；原材质列及手工内容保留。结果回写前检查商品/品类/规格/尺寸/颜色/说明/图片上下文及原字段值/来源，旧结果不能覆盖手工编辑。未知、部分组成、低置信度或证据不支持的结果留在待核对，只有当前预览核对通过商品参与可导入；手工补充后解除。来源简短展示，长依据不展示；无独立建议表格或采用步骤。最终确认才保存，证据和请求键不提交商品接口。服务端商品保存的材质可选字段契约不变。当前实现与验证见 [CAT-022](tasks/CAT-022-material-evidence.md)，交互沿革见 [CAT-021](tasks/CAT-021-category-material-review.md)。


Office Excel 导入记录聚合同一预览编号下已提交事务的商品接收回执。源文件名和字节数由上传时记录，同商品和发送回执一起提交。每次分批成功都会更新相应汇总，手工保存不进入导入记录。列表和详情默认仅向录入者开放，工作区主号可读取本工作区的全部记录。

Office Excel 预览新增 `existingModels`，按工作区及绑定供应厂集中核对已有厂内型号，界面展示跳过列表并仅选择新商品。确认导入携带 `skipExisting: true`，服务端在工作区事务锁内再次跳过已存在型号，再计算新增额度；返回值和历史商品数量只含实际新增商品，空结果批次不生成推送负载。跳过策略进入批次幂等摘要，旧请求默认 false，手工新增和编辑沿用重复及版本检查。详见 [CAT-018](tasks/CAT-018-import-existing-models.md)。

`GET /api/v1/office/local-products/capacity` 读取当前会话工作区的 `office_product` 主档数量和上限。新增商品在已有工作区事务锁内、处理批次幂等重放后校验剩余名额。并发保存共用这条校验；编辑已存在的主档无需新增名额。

商品库浏览入口 `GET /api/v1/products/browse` 统一返回本地和公共商品的分页结果。它从会话确定本地工作区，并按当前公共库开关决定是否读取 RSDP。普通搜索的本地关键词先做 NFKC、大小写与分隔符规范化，再按编码/型号/名称精确、前缀、连续包含、trigram 相似分层，以相似度、更新时间和商品 ID 稳定排序；trigram 阈值按词长分级，2-3 字保持严格、4-6 字放宽、7 字以上保持严格；职员桌、高管桌、主管桌、总裁桌的整词查询分别使用本桌型的名称别名，覆盖本地与公共目录，公共商品还匹配分类路径。这类查询在公共目录快照内完成可见性过滤和分页，其他普通公共关键词沿用 RSDP 搜索。普通商品库和去选品的联想请求在 `GET /api/v1/products/browse/suggestions` 携带 `includeShared=true`，按可见来源、分类和颜色读取本地和公共商品的名称与编码。公共候选复用浏览快照并过滤下架和本地同款覆盖。本地管理和旧客户端沿用本地联想。商品库直接回车提交输入原词，方向键选择或点选联想可提交具体款名或编码。前端搜索框按回车或「搜索」按钮提交，不再输入即刷新。两类商品按各自目录顺序交错，在一类读尽后继续另一类。分页结果保留各自的稳定 ID 和详情入口。本地商品确认保存后即可浏览和选用。公共商品固定只返回在售，普通分页用 RSDP 的在售总数计入商品库总数，分类及高级筛选用已过滤的在售集合计数。列表 DTO 省略记录时间。选品、组合、推荐和报价各自核验当前可用性。RSDP 读取失败时接口仍返回符合筛选的本地商品，并附公共库不可用状态。`GET /api/v1/products/{rspuId}` 只向经销商主号或本区录入员（`LocalProductService.canWrite`）返回商品、规格和图片的记录时间，其他账号对应字段为空。

本地商品管理列表与联想词共用名称、厂内型号和厂内编码的规范化及容错召回，但列表仍按更新时间和商品 ID 排序。管理页只有显式提交才更新已提交关键词，翻页、失败重试和空结果提示均读取该快照；输入变化或失焦会作废旧联想结果及待处理响应，两个搜索框在 `isComposing` 时不把输入法选字回车当成搜索提交。

审核单以最后一件商品处理完成的时间起算，满 7 天由 RSDP 数据保留任务整单清理。接收回执和精简结论与删除同事务保存，支持清理后的批次幂等回包及来源版本校验。

个人商品收藏按服务端会话用户隔离：`office_favorite_folder` 保存默认分组与用户自建分组，`office_favorite_item` 以 `(folder_id,rspu_id)` 保存多分组商品关系。`rspu_id` 保存商品弱关联，RSDP 编号沿用旧值，Office 本地编号带 `OFFICE-LOCAL-` 前缀。接口提供当前用户分组/数量/商品选择、自建分组、完整勾选事务保存及已收藏商品 ID。快捷添加在相同写入接口携带 `append: true`，在锁内追加分组，写入时核验商品可见性和分组归属。详见 [CAT-008](tasks/CAT-008-personal-favorites.md)。
项目商品收藏使用独立的 `office_project_favorite_item`，以 `(project_id,user_id,rspu_id)` 联合主键实现每个成员在每个项目下各自收藏，不与个人分组混用。项目切换只刷新项目收藏状态；个人爱心跨项目保留。服务端从会话取得用户并逐次核验项目访问权和商品可见性。统一收藏弹窗只合并交互，不合并两套数据。详见 [CAT-009](tasks/CAT-009-project-favorites.md)。
收藏中心 `/favorites` 对所有登录角色开放：侧栏账号浮层新增「收藏」直达入口，工作区账号仅主号可管理，报价入口按项目授权展示。个人与项目收藏各新增只读商品列表接口（`/favorites/items`、`/projects/{projectId}/favorites/items`），按收藏时间倒序，复用商品可见性过滤，他人收藏夹与无权限项目分别返回 403；自定义收藏夹可经 `DELETE /favorites/folders/{folderId}` 事务删除（默认夹保护、归属校验）。认证关闭的本地开发使用固定 `LOCAL-DEV` 用户读写收藏；数据库结构不变。详见 [CAT-010](tasks/CAT-010-favorites-center-page.md)。

自选组合复用 `/api/v1/office/product-bundles`（真实/本地商品、变体、数量、revision 乐观锁、可应用房间方案）。商品库收藏侧栏的 `ProductComboPanel` 在旧面板基础上提供多组合卡片管理：命名创建/重命名、删除确认、缩略图网格拼贴（失效标注）、展开/收起明细、拖拽与空位＋选品弹窗（规格选择）。保存成功后仅用返回的 revision 结果更新本地，不整表回拉，创建/改名/增删不会被慢回拉覆盖；商品库与详情页共用每账号 10 个组合的上限。服务端按账号锁定创建并计数，组合内最多 5 个商品条目。本地商品条目使用带 `OFFICE-LOCAL-` 前缀的商品 ID 与原始规格 ID。详见 [CAT-011](tasks/CAT-011-self-select-combo.md)。
Office 从主库读取 `rspu_variant.dimensions` 中的毫米尺寸，旧 `widthCm/depthCm` 数据继续兼容。画布旧候选的厘米字段由毫米向上取整，当前模块宽深推荐使用下述精确毫米路径；完整匹配仍需补齐品类、结构和方案核验。
商品详情的 `variants[].dimensionsText` 复用同一尺寸转换，提供可空的毫米显示文本。页面优先显示供应商尺寸原文，再读取结构化尺寸及旧尺寸编码。见 [CAT-009](tasks/CAT-009-structured-variant-dimensions.md)。

RSDP 商品详情的 `GET /api/v1/products/{rspuId}` 返回主档 `materialTags` 和原始 `description`。Office 在商品资料中用材质字典解析标签名称并显示原始描述，规格继续读取 `variants[].materialText` 和 `materialCode`。规格无材质且主档有标签时，页面提示「见商品资料」。

本轮模块尺寸推荐直接使用 `OfficeProductDto.widthMm/depthMm/heightMm` 的精确数值，旧厘米字段仅兼容显示。服务端读取已保存且全部家具已确认的指定空间/模块，分别比较旋转后的宽深，按两轴最小占比分档；查询及选择都核验当前修订以及商品和变体的在售状态。选择以现有 `office_canvas` JSON 记录 `productSelection`（真实 SKU/商品、尺寸、旋转、价格与清单行），同规格批量选择不改预留几何；工作区事务 advisory lock 与同事务清单/画布写入；锁替换和资料表清理见 [WORKSPACE-001](tasks/WORKSPACE-001-remove-project-info.md)。接口与验证边界见 [RECOMMEND-002](tasks/RECOMMEND-002-module-size-matching.md)。

公共商品选品按 `rspuId` 与完整规格 ID 从当前授权目录实时核验，允许绑定推荐列表外的合格商品。旧请求仅提交规格 ID 时先在可见目录定位主档，随后仍执行同款覆盖、在售状态、尺寸、品类、售价及画布版本校验。详见 [CAT-013](tasks/CAT-013-catalog-selection-tray.md#2026-12-07-pr-63-公共商品自由选品)。

款式排序先按当前已确认排版核验品类、尺寸和商品权限。获得的款式引用分别在工作区私有索引和 RSDP 目录索引中评分，文字和参考图分别比较同模型的余弦距离后融合全局名次。目录资料明确匹配偏好卡的规格优先。缺少向量或排序服务不可用时仍保留合格候选。服务端在返回前再次核验画布修订及空间方案，应用时复核规格和参考价。本地选品使用命名空间化的款式与规格引用，清单、方案及渲染按访问权限读取。详见 [RECOMMEND-004](tasks/RECOMMEND-004-style-preference-ranking.md)。

品类匹配从已保存家具图例或旧实例名称推导需求。网关保留主库 `categoryPath` 及规格名，目录同步时为分类和名称都模糊的商品补读详情中的 `sixDimTags`。尺寸适配后按品类证据和宽深贴合度计算 `relevanceScore`，`matchReason` 返回依据，旧 `fitRatio` 和 `tier` 继续表示尺寸。推荐和应用共用匹配逻辑，无品类相关性或有明显冲突的商品不会进入候选。
供应商的包数、CBM 体积和重量原表值分别保存在变体字段，与采购数量、商品尺寸分开；重量源表没有明确单位，不推断为千克。
渲染输入包含所选商品的真实尺寸、资源、位置与方向；缺少资源的降级及概念图标识由 RENDER-001 明确。

2026-12-17 手动成组拖动在同一次画布提交中写入坐标并复核相对位置发生变化的接缝。沿同一接缝移动且仍共边时保留连接。断开的父级与对桌关系被清理，独立桌脱组，仍相连的桌重新计算主续标记。Y 桌子件以自身 0 号臂连接父件，父件使用记录的端口编号。组合排版的按人数确认和预估共用座位数，固定套数确认沿用组合内的办公家具件数。详见 [PR #111 后续修复](tasks/LAYOUT-057-manual-desk-groups.md#2026-12-17-pr-111-后续修复)。

### 5.1 分组排版与待应用预览（当前实现，2026-10-20）

会议线稿以目录稳定 ID、二维矢量图块和毫米规格为输入，组合规划输出独立桌、椅及附件实例。培训拓扑以可选 `layoutPreferences.meetingTrainingArrangement` 保存在现有画布 JSON 中，缺省为单向课堂。环桌分段数为实例宽深的派生值，完整环桌仍按单件保存，可在预览和已排实例查看其组成。前后端对曲线桌外轮廓及斜向座椅相交使用相同几何规则。详见 [LAYOUT-047](tasks/LAYOUT-047-meeting-furniture-reference.md)。

2026-11-16 组合布局按设计策略比较候选。经理办公室使用主管桌或高管桌，组合位置含横纵向和边界锚点，以办公工位及功能达成优先，入口通路采样、椅后与柜前净空参与排序。2026-12-11 起组合面板移除离墙、组合净距和距保留家具三项自定义输入，新组合固定使用 `OFFICE_LAYOUT_SPACING`（离墙 0、组合净距 900、距保留家具 0 mm）；默认间距仍随候选应用保存，客户端和 Java 保存核验按同一组标识读取，历史布局保留各自已存间距。单模块面板仍保留三档间距。

「参考原图」复用图纸分析版本和底图毫米变换。组合布局中的紫色「参考原图摆位」按钮直接读取当前楼层授权底图，按空间外扩 120 mm 裁切并调用 recognize，不要求另选布局类型或家具图例；请求继续携带全量动态图例与裁图/房间毫米尺度。2026-12-11 起提示词要求模型选定一条图例记录后，以该记录固定 widthMm/depthMm 和方向生成 bbox：有有效尺度时按 crop 计算归一化宽深并保持可见中心，同一 templateId 多规格不得混用，不得按绘制大小、遮挡或截断缩放；后端透传 bbox，尺度缺失或校验失败时把置信度降为 low。已有家具须显式确认清空，成功裁图并重新核对画布后才执行。识别任务由 store 跨页面持有，结果仅在空间几何/校准、图纸版本、方案作用域和家具排版签名仍匹配时进入可编辑参考草稿。泡泡图改名、显隐、设主只改变展示信息，可继续恢复草稿。全部有效项（包括 low）先按归一化 bbox 与 crop 换算为草稿家具，不自动写正式画布；low 须逐项确认或删除，确认、拖动、旋转只把实际操作项记为 manual。草稿使用与正式画布相同的占地几何标注重叠双方和空间轮廓越界项，红色虚线随拖动实时更新，但不替代应用校验。用户点击「应用当前方案」后才跨全部功能写入，复用同一排版入口校验真实房间、障碍、通道及实体重叠，失败保留草稿和任务；泡泡图仅用于可视化，不参与边界校验；原图摆位不继承自动组合间距。家具记录源分析、版本及 MANUAL/ESTIMATED 来源。见 [LAYOUT-043](tasks/LAYOUT-043-reference-and-mixed-layout.md) 与 [LAYOUT-055](tasks/LAYOUT-055-direct-reference-recognition.md)。

兼容画布 JSON 的 ZoneObject 增加可选 `layoutPreferences`：策略、明确目标人数、桌长调整/椅子生成、拉椅毫米预留与入口/禁放矩形。FurnitureObject 增加可选 `layoutGroupId` 与 `layoutRole`，新自动组为 `auto:{spaceId}`、角色 primary/seat。未标记手动实例保留；旧自动设置仅在同模块时兼容归组。空间身份、毫米世界坐标和目录快照保持既有契约。

2026-12-16 手动职员桌成组（LAYOUT-057）：`FurnitureObject` 可选 `manualGroupId/manualUnitId/manualUnitIndex/manualUnitKind/manualPartIndex` 记录稳定组合与单桌/对桌单元，`manualParentId/manualParentAnchorId` 记录开放锚点，`manualDeskRole` 仅记录主续标记；Y 链路另存 `manualChainOrder/manualFlowAngle/manualFlowStepMm`。这些字段与 `auto:{spaceId}` 隔离，只在显式编辑时规范化，不在旧数据读取时迁移或自动保存。整组复制重建组、单元、实例和父级 ID；不完整复制清除组合字段。扩展先按整批实际轮廓硬校验，再单次 objectUpdate 写入和撤销。Y 桌图例、碰撞和 3D 共用 `yDeskGeometry.ts`，三臂外端直边及八步二次凹弧经耳切三角剖分；斜臂对桌按非等比缩放后的实际外端边法线延伸，避免把理想径向当成贴合法线。Java 确认端使用同一轮廓采样与三角剖分，Y 一件按三个目标人数、一个固定家具模块计算，不改变选品数量。详见 [LAYOUT-057](tasks/LAYOUT-057-manual-desk-groups.md)。

手动组主续按 `row-left/row-right` 与 Y 臂链路构成共享桌腿连通分量，普通上下对桌不自动并入该分量；上下配对仍由单元 ID 保持，新对桌与旁边桌实际侧贴时补记侧接父级，避免整排各自成为主桌。直线/L 默认最左/最上端为主桌且只允许头尾改标，Y 默认 Y 桌。直线上下及 Y 同组第二件通过旋转与镜像的组合实现沿实际拼缝反射，不能用单纯 180° 中心旋转代替。L 扩展显式传入本次 `mirror/same` 组合方式，默认镜像、同向保持朝向，各方向支持批量逐件接续；手柄分别试算两种方式，且 L 对桌后每件仍按实际凹形轮廓开放后续端口，后续件独立建单元，不套用直线桌禁止三件叠组的限制。Y 臂和直线链末端可选择 `straight/y`，分别生成 N 组双桌或 N 张 Y；新增 Y 以臂 0 对接，批量沿开放臂连接，已连接臂关闭，不提供镜像选项。目录手动放置优先识别左右侧接，再识别上下共边 pair，保留原摆位朝向。L 对桌另为每件试算逐件左右复制，完整单元和单件入口按实际碰撞分别保留。显式多选子集拖动只提交选中 ID，不按手动组重新扩展；桌间净距在选中和未选中状态都不自动显示，离墙尺寸、单件尺寸和主动测距不变。整组旋转/镜像绕共同 pivot 更新所有中心、朝向和 Y 流向；扩展手柄由完整候选实际碰撞试算决定，连续目录放置只在有效左右共边时成组。

`planLayoutProposal` 是候选生成的纯函数；草稿预览通过页面局部状态传给画布，不写入持久化对象。应用检查空间/家具输入 sourceKey，并直接提交当前预览快照（包含手动拖动后的完整家具数据），不再重新求解；提交前对最终几何做硬约束校验，同步替换自动组、保存需求、清除本空间确认及失效选品，单次撤销恢复关联状态。仅改预览不取消当前已保存方案确认。前端与 Java 保存/推荐入口独立检查已确认家具的物理轮廓、冲突、预留及座位条件。未知建筑通道仍需现场核验；详情见 [LAYOUT-014](tasks/LAYOUT-014-layout-planning-review.md) 和 [LAYOUT-042](tasks/LAYOUT-042-apply-edited-preview.md)。

自动布局入口在打开款式推荐前复核当前排版约束，已有有效确认时跳过重复保存。白模鼠标拖动和二维画布提交使用同一 `moveFurnitureGroup` 动作，落位后记录撤销并使当前空间排版确认失效。见 [PR #95 合并修复](tasks/LAYOUT-042-apply-edited-preview.md#2026-12-14-pr-95-自动布局入口合并修复)。

2026-10-29 组合布局采用整体候选：选择功能模块不立即出图，生成后比较工位集中、会客优先和沿墙收纳方案，再按目标缺口、跳过品类与紧凑度选择。`planMixedLayout` 输出最多 3 个候选；当前与单模块统一由 `applyLayoutProposal` 直接应用选中的实时预览快照，不再按索引重算。候选统一校验轮廓、保留家具、建筑约束和通道，`zoneLayoutExclusions` 已输出画布排版坐标，组合布局直接复用，禁止二次翻转。功能包按真实使用关系组织：会议桌居中，长边两排椅子相对桌面中心排列且短边座椅相向，沙发/会客形成交流区，不再使用主家具与配件逐行拼接。候选排序先比较会议区中心偏移，再比较紧凑度，玄关/吧台提供不同沿墙位置，避免主要场景挤在角落。

2026-10-29 座椅侧净空与椅子活动区改为复核提醒：默认 560mm 和 `seatClearanceMm` 均为项目策略值，不是建筑规范硬条件，不再阻止排版确认或保存。`confirmedLayoutProblem` 与 Java 校验继续拦截实际越界、重叠、禁放区、通道、无效几何和目标人数不足；`confirmedLayoutWarning` 仅在推荐区域提示现场复核，自动布局与手动排版共用同一口径。

2026-10-22 通道（LAYOUT-021）：`layoutPreferences.channels` 保存横/纵向通道（世界毫米位置与宽度，可选 `clearanceMm` 两侧净距，禁放带按 宽度+2×净距 处理），随画布 JSON 持久化与撤销；通道（含净距）经 `clampChannelsToZone` 钳制在空间包围盒内，拖动预览/提交、面板输入与渲染矩形均不越界。课桌式网格排版按通道切段分列/分排（切段始终按未裁剪禁放带全轴切分，桌列不跨通道线），纵向通道可「仅从二排起」保持首排完整（首排深度以 `layoutSettings.firstBlockDepthMm` 随实例保存供确认豁免）；沿边/中央通道/会议/职员样式排布把通道作硬阻挡并入避障。禁放带再按房间多边形裁剪（LAYOUT-027，`clipRectToRingRects` 扫描线分段，矩形空间输出与包围盒钳制完全一致；凹形空间一条通道可输出多段矩形，渲染/压占校验/避障用裁剪后分段）；`startMm`/`endMm` 端点留断收窄走向跨度（LAYOUT-028，缺省贯通，与「仅从二排起」按交集叠加），旧数据无此字段按贯通处理；画布走向交互（LAYOUT-040）：条带拖动同时响应垂直分量（改位置）与走向分量（`shiftChannelTravel` 整体平移起止窗口，贯通通道走向钳制为 0 不响应），选中后走向两端出现端点拖柄（`clampChannelTravelEndpoint` 单端改 startMm/endMm、保持 起<止、拖回边界恢复该端贯通），走向分量不参与吸附（位置分量吸附语义不变）；确认校验家具（旋转占地）不得压占通道——服务端核验等价于裁剪后语义（被确认家具必须先完整落在轮廓内），仅端点留断同步进服务端 band 计算；通道与入口的衔接/截断校验为提示级（LAYOUT-029 `channelEgressHints`：入口代理=人工标注的门洞净空，识别层不产出门数据，未标注只提示未核验；后端不接入，无 warnings 通道）；通道增删改与画布拖动经 `updateZoneChannels` 使本空间排版确认与已提交方案失效，不影响其他空间。通道宽度与净距数值为可调整策略，不声称符合建筑规范；弧形布局斜向通道与服务端通畅性核验待后续，见 [LAYOUT-021](tasks/LAYOUT-021-canvas-aisle-channels.md)、[LAYOUT-027](tasks/LAYOUT-027-channel-polygon-clipping.md)、[LAYOUT-028](tasks/LAYOUT-028-channel-endpoint-breaks.md)、[LAYOUT-040](tasks/LAYOUT-040-channel-travel-drag.md)。

2026-12-02 通道复制与连续放置（LAYOUT-051）：当前空间可将已有通道复制为 session-only 快照，列表/属性卡「复制并放置」或 Ctrl/Cmd+左键点击通道条带直接进入跟随指针的连续放置，Ctrl/Cmd+V 可从设置面板或其他工具根据快照启动放置（不提供 Ctrl+C 通道复制快捷键）；底部「再次粘贴」复用快照。通道列表默认收起且同时最多展开一条，浮动编辑卡钳制在顶部悬浮提示之下，避免遮挡画布与按钮。宽度、净距、端点及「仅从二排起」保持，提交生成新 ID 并统一走 updateZoneChannels 撤销/持久化/排版失效路径。Esc、右键或顶部按钮只取消放置且保留已提交通道；复制快照和幽灵预览不持久化。有限通道复制保留走向长度，边界与多边形裁剪沿用既有规则；完全重合不重复提交。详见 [LAYOUT-051](tasks/LAYOUT-051-channel-copy-placement.md)。

2026-10-26 椅背对背通行净宽（LAYOUT-038）：配对排布椅背相对间隔净宽 = 2×拉椅预留 + `CHAIR_BACK_PASSAGE_MM`（500mm，策略值）；`planOfficeFurniture` 对 faceToFace 组内间隔与 backToBack 组间排距自动加宽（`rowAisleMm`），放不下自然减排；样式参考排布（adaptive 预设）间距按素材固定不加宽、低于净宽只提示（035 黄级 `chair-back-gap`）；课桌式全同向与 centerAisle 不适用；确认校验与后端不纳入。见 [LAYOUT-038](tasks/LAYOUT-038-chair-back-passage.md)。

2026-10-26 校核预警分级（LAYOUT-035）：`layoutPanelWarnings` 统一产出分级提示——红=会被确认/应用拒绝（方案无法排出、座位不足目标），黄=低于策略阈值（通道宽度 900mm、入口衔接/截断 600mm、人均面积 2.0㎡/座、边缘补位），info=未核验/现场核验说明；黄/红附修改建议，全部数值为策略值非规范。023/029 提示迁入同一展示位并保留旧 testid（`layoutWarningTestId`），`channelEgressIssues` 提供结构化分级出口；净面积统一走 `zoneNetAreaMm2`（与 034 候选指标同源）。硬校验拒绝语义不变，后端不接入。见 [LAYOUT-035](tasks/LAYOUT-035-warning-levels-and-advice.md)。

2026-10-31 求解目标三口径与可解释评分（LAYOUT-036，P0）：`layoutPreferences` 增加可选 `objective`（`target-seats` 缺省 / `fixed-quantity` 固定件数 / `max-capacity` 容量探索）、`fixedQuantity` 与 `scoreMode`（`balanced`），缺省路径逐分位保持旧行为；`layoutObjectiveGoal()` 原值直通不截断（非法输入仍由既有校验拒绝），`max-capacity` 归一 goal=0 不设上限并附「非施工或法规核准容量」提示，固定件数报告已放置与缺口。纯函数独立模块 `utils/layoutScoring.ts`（layoutPlanning re-export）：`layoutCandidateScoreDetail` 五子项（fulfillment/comfort/zoning/utilization/alignment，权重 40/25/20/10/5 为策略初始值）+ 人读理由/扣分项，`balanced` 按总分降序；`layoutTopologyKey`（标签词干去数字+朝向+行列+补位结构）驱动 `selectDiverseCandidates` 差异化 Top3，不足按分数序补足不编造。`planLayoutProposal`/`planMixedLayout` 两引擎同口径接入，失败返回 `problemAdvice`；设施提示（`facilityLayoutHints`）仅作建议性警告。候选始终是只读预览不落库，用户点选一个应用上画布后继续手动调整（LAYOUT-039 的 A/B/C 保存/确认/归档层已于 2026-11-02 按用户要求移除）。组合布局放置失败由 `continue` 改 `break`（占用只增不减，语义等价，修复 500 件容量求解阻塞 UI）。2026-11-02 起面板候选按用户定稿改为三档间距出方案（同日 v3 修订）：`OFFICE_LAYOUT_SPACING_PRESETS`（紧凑/标准/舒适，策略值），`planTieredLayoutProposal`/`planTieredMixedLayout` 通过 `officeLayoutSpacingVariants` 从当前标准间距派生三档后各求解取最佳（紧凑相对标准排间/面对净距 −100、同排 −300 mm；舒适排间/面对净距 +300、同排 +200、离墙 +600、背靠中缝 +300 mm；紧凑最小为 0，其他预留不变），标注 `spacingTier`、几何相同去重、失败进 warnings；候选固定 标准→紧凑→舒适 顺序、不按分数重排，candidates[0] 即默认标准基准；无「自定义」候选。修改标准间距后三档联动，非法输入仍由引擎拒绝；受完整单元/最小净距约束时重新求解可保留相同几何。卡片仅显示档位名和数量/座位；工位存在组间净距时复用画布 `officeLayoutClearances` 显示实际最小净距，其余显示利用率。点击候选显式开启预览，避免预览关闭时仅切换高亮而画布不动；评分明细仍保留在引擎数据内。候选卡经 Teleport 落在画布右下角浮层（CanvasBoard `#layout-candidate-dock`）。候选由同一函数生成；应用直接提交当前预览快照（含手动调整），不再按索引重算，底层单档引擎语义不变。见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)。

2026-10-26 多方案候选（LAYOUT-034）：`planLayoutProposal` 返回 `candidates` Top 3（`LAYOUT_CANDIDATE_TOP_N`），课桌式网格经 `OfficeLayoutPlan.alternates` 暴露 auto 内部评估过的朝向/对齐变体，会议枚举尺寸×朝向×位置；候选按 `layoutCandidateScore` 降序——目标达成 1000 分/座封顶于目标、超出 1 分/座、未指定目标按容量，并列保持生成顺序（既有默认方案不漂移），面积利用率/人均余量只展示不参与排序；家具集合签名去重（方形家具归一化旋转角）。面板以 `layoutCandidateKey` 签名跟随选中候选，应用时 `applyLayoutProposal` 直接提交当前预览快照，预览不落库与应用/失效语义不变。评分权重与指标均为策略值，非规范，见 [LAYOUT-034](tasks/LAYOUT-034-candidate-scheme-comparison.md)。

2026-10-30 家具布置区（GEOM-016）：ZoneObject 增加可选 `layoutRegions` 数组（`LayoutRegion`：regionId/spaceId/name/polygonMm/shape?/ellipseBoundsMm?/color?/isPrimary/visible/enabled/wallOffsetsMm），随画布 JSON 持久化，旧画布无该字段一律按空数组、严禁自动创建。polygonMm 为世界毫米 Y 向上（与障碍 `geometry.outer` 同一约定），画布换算用 `layoutRegionRing`/`layoutRegionWorldRing`。2026-12-11 起该区域仅用于泡泡图可视化，**不再限制家具可排范围**：`enabled`、`visible`、`isPrimary` 只影响展示/编辑，手动放置、自动排版、组合排版和 Java 确认核验始终以真实房间完整轮廓为硬边界；家具可跨出或完全离开泡泡图，但不得越出真实房间，碰撞、障碍、通道及组合净距继续独立校验。同空间最多一个 isPrimary（`sanitizeLayoutRegions` 收敛），删除主区时首个剩余区自动升主；绘制/移动/顶点提交经 `saveZoneLayoutRegion` 完整校验（自交/退化/越界拒绝落库），列表操作经 `updateZoneLayoutRegions`（启用集合或多边形签名实际变化才使本空间排版确认失效，不改空间复核确认——reviewConfirmation 白名单不含 layoutRegions）；空间几何变化造成的越界/畸形区域保留并由 UI 标记「需人工修复」，不静默裁切。每条边长度与距墙为只读量测（外法线射线），不用于几何内缩。矩形/椭圆工具栏可打开现有家具目录，在泡泡图内点击仍走统一 `zoneId` 家具放置链路。隐藏泡泡图并关闭管理面板后，画布提供「显示隐藏的泡泡图」恢复入口，重新打开管理面板即可调整显隐。无数据库迁移（objects_json jsonb 透传）。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md)。

2026-12-11 矩形布置区角点缩放（GEOM-016）：新创建区域显式保存可选 `shape=rect/polygon`，只决定前端编辑交互，不参与面积计算或家具边界校验。`rect` 拖角通过 `resizeLayoutRegionRect` 固定对角、沿两条局部邻边独立缩放，支持随空间旋转的矩形；退化、非矩形或翻转目标保留最后有效预览，保存仍走 `saveZoneLayoutRegion`。`polygon` 与缺失/未知 `shape` 的旧数据继续单顶点编辑，不按四点或直角迁移。字段随画布 JSON 透传，无 API、数据库或 Java 校验变化。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md#2026-12-11-矩形布置区角点缩放)。

2026-12-11 布置区椭圆与快捷工具栏（GEOM-016）：`shape` 扩展 `ellipse`，新增可选 `ellipseBoundsMm`（四点矩形控制框）和 `color`（严格 `#RRGGBB`）。矩形切换椭圆时，按局部 U/V 半轴生成固定 64 点内接多边形写入 `polygonMm`，控制框仅用于四角缩放和精确切回；二维显示与白模共用实际椭圆采样轮廓，泡泡图不参与家具边界或 Java 校验。移动、空间旋转和单位校准通过共享点变换同步两类环。椭圆不生成 64 条弦量测。选中可见 rect/ellipse 时，屏幕坐标工具栏贴区域下方（空间不足翻上方），提供添加家具、形状切换、预设色板和叉号删除；颜色只改二维显示且不失效排版，形状变化走完整保存校验并失效本空间排版。白模使用椭圆采样轮廓，并与二维一样排除 `visible=false` 的泡泡图，继续既有统一材质。普通多边形和无 `shape` 旧区域不显示工具栏。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md#2026-12-11-布置区快捷工具栏与椭圆颜色)。

2026-12-16 泡泡图标准形状与独立边框（GEOM-016）：`shape` 新增 `roundedRect/circle`，标准形状以 `polygonMm` 保存实际轮廓、以可选 `boundsMm` 保存四点控制框；圆角半径为短边 12%，正圆两局部轴等长，移动、角点缩放、空间旋转和校准同步变换实际环与控制框。新增可选 `borderColor/borderStyle` 及 `fillOpacity/borderOpacity/borderWidth`，填充与边框透明度 0–1、描边 1–12px 屏幕像素（`stroke-width / zoom`），与 `color` 独立；缺省虚线，选中仅临时实线，不改保存值。样式只影响二维，白模继续使用实际点集和统一材质。标准矩形/圆角矩形拖边固定对边单轴改尺寸，正圆拖边/拖角始终绕圆心等比；多边形及无 `shape` 旧数据继续使用实际顶点，旧 `ellipse/ellipseBoundsMm` 只作兼容读取，不自动迁移。画布只显示名称，不再输出泡泡图边长/距墙文本。样式修改不失效排版，几何修改仍走原有校验、撤销、自动保存和排版失效。无 API、数据库或 Java 改动。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md#2026-12-16-填充边框透明度描边粗细与边线拖拽续)。

2026-12-17 泡泡图形状切换与多边形重绘（GEOM-016）：所有可见区域显示纯图标形状按钮。多边形转 `rect/roundedRect/circle` 在同一 `regionId` 按实际轮廓轴对齐包围盒原地转换；标准形状选多边形则隐藏旧图并进入当前区域的逐点重绘，手指光标可取点，Enter/双击完成才由 `replaceLayoutRegionPolygon` 替换，Esc/换工具/切空间恢复。重绘期间不修改已保存数据，其他泡泡图不拦截取点。Backspace 撤回最后一个草稿点；非法/越界轮廓不提交。转换与替换沿用完整校验、样式、撤销和持久化，无 `shape` 旧数据仅显式操作时变更。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md#2026-12-17-四种形状切换与多边形重绘)。

2026-12-17 泡泡图九色与快捷入口精简（GEOM-016）：填充和边框色板仅提供黑、白及红/橙/黄/绿/青/蓝/紫共 9 色，不再提供自定义取色器；旧合法颜色不迁移。填充与线条不透明度继续分别绑定 `fillOpacity` / `borderOpacity`。泡泡图快捷栏移除添加家具加号和事件透传，右侧「手动布局」页签及家具图例到画布的既有放置链路不变。见 [GEOM-016](tasks/GEOM-016-layout-boundary.md#2026-12-17-九色色板与工具栏精简)。

2026-12-16 编辑轮廓 Ctrl/Cmd 等比缩放（GEOM-007）：编辑模式下普通拖顶点仍是单点微调；按下 Ctrl/Cmd 拖顶点等比缩放——四顶点矩形固定对角，任意多边形以包围盒中心为固定点、保留顶点数量/顺序/凹口、面积按比例平方变化。手势语义在 pointerdown 固定，拖动中松开修饰键不改变操作；松手距起点不足 3 个屏幕像素时保留原轮廓，不产生画布修订；零缩放、翻转、自交或非法指针终点松手不提交（含先出现有效预览、最后越过中心的场景）。松手仅调用一次 `updateZonePolygon`，继续共用撤销、尺寸/面积联动、复核/排版失效和自动保存。角点使用靠近顶点的即时两行 tooltip，Ctrl/Cmd 下全部多边形顶点高亮并显示方向光标，灰色原轮廓和指针旁比例/尺寸提示均为临时交互，不新增常驻开关；点击图形外空白可退出编辑，平移、重描、补点和弹层不按空白退出处理。见 [GEOM-007](tasks/GEOM-007-free-contour-transform.md#2026-12-16-任意多边形等比缩放与即时角点提示续)。

2026-12-22 空间旋转与等比缩放（GEOM-023）。手柄按下时绑定空间 ID 与包围盒中心，切换选中空间取消预览。旋转与轮廓缩放共用 3 个屏幕像素的拖动阈值，阈值内松手不改动轮廓。编辑轮廓时使用 Shift 启动等比缩放，矩形固定对角，任意多边形固定包围盒中心。见 [GEOM-023](tasks/GEOM-023-space-rotate-handle.md#pr-133-合并评审修复)。

2026-12-23 尺寸校准底图归属（GEOM-024）。`ZoneObject` 增加可选 `calibrationDrawingId`；识别和带图手画记录当前底图，拆分与同源布尔结果继承，混合来源不继承。校准按稳定底图 ID 限定目标并区分几何变化；更换底图后的独立旧房间不参与换算，同比例重复应用保持尺寸与确认。只改归属不使空间复核或排版确认失效。画布 JSON 透传，无 HTTP 接口或数据库迁移。见 [GEOM-024](tasks/GEOM-024-calibration-drawing-provenance.md)。
2026-12-23 飞书式编辑轮廓、边框双箭头光标与点击角点改边长（GEOM-024）。编辑轮廓模式下角点默认拖动改为自由缩放（矩形固定对角并保持直角与旋转角；任意多边形固定对侧包围盒边并按被拖顶点相对固定边的实际投影计算比例，确保被拖顶点跟手），`Alt` 在 `pointerdown` 时锁定为等比缩放（拖动途中按/松 `Alt` 不切换手势）。悬停边框显示法线方向双箭头、悬停角点显示斜向双箭头、悬停 `＋` 补点保持十字光标；`＋` 新插入转折点保留单点即拖与辅助线。点击角点高亮相邻两条边的尺寸标签，点击标签弹出 mm 数值输入框（遵循 `geometry-rules.md` 的 `> 1 mm` 最短有效边规则），使用稳定顶点与边端点 ID 定位，仅在显式存在有效 `rectangleFrame` 时按矩形传播对边，否则按多边形仅移动选中顶点。见 [GEOM-024](tasks/GEOM-024-feishu-contour-edit.md)。

2026-10-30 设施/点位标注（GEOM-018）：ZoneObject 增加可选 `facilities` 数组（`SpatialFacility`：facilityId/kind/spaceId/shape/pointsMm/sizeMm/clearanceMm/visible 等），与障碍分开建模——点位型（POWER_OUTLET/DATA_OUTLET）、线型（SKIRTING）、占用型（FIRE_FACILITY/ELECTRICAL_BOX），不混入矩形障碍模型。默认语义全部为标注与提示：不扣净面积、不进入 `zoneLayoutExclusions`、不参与排版硬阻断；占用型操作净空 `clearanceMm` 必须来自人工标注（净空环为占地包围盒外扩，诚实标注），缺省只提示；需要实际禁放时另建 NO_PLACEMENT 障碍。pointsMm 为世界毫米 Y 向上；`saveZoneFacility` 校验通过才落库且不失效排版确认；`facilityLayoutHints` 提供提示级排版提醒（踢脚线只承担全局提醒）。服务端无改动（jsonb 透传、不参与确认核验），无数据库迁移。见 [GEOM-018](tasks/GEOM-018-spatial-facilities.md)。

2026-12-01 单空间设计画布支持沿墙拖绘踢脚线，电源和弱电使用 50–600 mm 的等比缩放矩形标记。读取本地草稿、服务器画布或 Plan A/B 时兼容旧单点。点位格式转换保留画布修订与排版确认，转换结果随正常保存写回。建筑约束在单空间设计画布显示，仍参与原有的面积和排版计算。详见 [GEOM-018](tasks/GEOM-018-spatial-facilities.md#2026-12-01-pr-41-合并修复)。

2026-12-21 消防净空禁放规则（SE-R08）：`SpatialFacility` 增加可选 `clearanceConfirmed`；仅人工确认且正数 `clearanceMm` 的 `FIRE_FACILITY` 净空（占地包围盒外扩，口径同 `facilityClearanceRing`）对非座椅类受限家具构成禁放硬规则，可移动座椅（`layoutRole=seat` / `chair-*` 模板 / 座椅类目）允许进入。历史提示型（存量净空未确认）与无可信尺寸（缺净空或非正数，默认参考范围 300mm 仅视觉提示）只提示不阻断；新建设施不再自动写入 300mm 净空。手动放置（`officePlacementHardProblem`）、自动排版（通用/自适应/规则/组合与混合排版）与后端确认（`OfficeLayoutValidationPolicy.requireConfirmedValid`）共用同一规则；确认净空的值/位置或确认状态变化经绑定签名使本空间已确认排版失效并提示待复核。无数据库迁移（jsonb 透传）。详见 [SE-R08](tasks/SE-R08-fire-clearance.md)。

### 5.2 项目报价存储（QUOTE-001）

经销商对公共商品试算时按所选 RSDP 规格销售价乘报价系数，默认 1。规格缺独立价时使用主档销售价。确认和导出重读当前销售价并核验试算金额，已确认记录按快照回读。

报价主表保存确认总额、版本和有序的 `fees_json`，商品明细表保存确认时的商品信息、数量和价格。行小计和明细统计从保存的明细计算。项目内版本唯一且最多一条当前确认记录，确认事务锁定项目行后分配版本。确认报价时按报价行涉及的楼层逐一要求 `office_proposal_confirmation` 存在当前有效的方案确认快照（缺失或失效即拒绝，2026-11-25，QUOTE-002）；试算与导出不拦截。见 [报价任务与迁移说明](tasks/QUOTE-001-project-quotation.md)、[报价方案确认门禁](tasks/QUOTE-002-quotation-proposal-gate.md)。

2026-11-25 新增只读接口 `GET /api/v1/office/projects/{projectId}/quotation/latest-record`（QUOTE_READ）：返回任意状态最近一条报价记录的 `quotationId`、`status`、`revision` 与 `createdAt`，不含金额与价格；方案确认页在历史楼层小计隐藏且无已确认报价记录时，用它展示最近报价记录的版本和时间。

2026-11-30 新增只读 `POST /api/v1/office/projects/{projectId}/quotation/confirmed-match`：服务端比较当前草稿与项目最新 `CONFIRMED` 报价主表及有序明细快照，匹配时返回 `quotationId/revision/createdAt`，供预览弹窗禁用重复确认并显示该版本。匹配状态不替代正式确认服务端校验；`latest` 仍用于完整回显，`latest-record` 仍用于任意状态历史摘要。

2026-12-01 `confirmed-match` 增加报价行楼层的方案确认来源比较：商品、金额等可见内容相同但方案确认 ID 不同仍按未匹配处理；无报价行楼层的额外来源不参与比较，报价行来源缺失时不匹配。正式确认的当前方案门禁和版本分配不变。

2026-12-02 报价核对与正式确认共用楼层方案校验。草稿来源缺失、失效或已换版时，核对响应返回 `proposalError`，弹窗提示重新试算。`POST .../quotation/export` 下载草稿且不生成版本。`GET .../quotation/{quotationId}/export` 导出已确认版本的持久化金额。毛利率报价金额统一按 `HALF_UP` 计算到角，历史报价按原金额导出。

2026-12-11 已确认报价接口 `GET .../quotation/latest` 仅向同时拥有报价查看和毛利查看权限的当前项目负责人返回 `goodsGrossProfit`。商品毛利合计由确认快照中的商品价差与数量计算，排除附加费用。快照缺少完整价格时省略该字段。响应禁止缓存。出厂价掩码、计价参数和导出权限沿用原有规则。

### 5.3 房间方案和楼层确认（FLOW-007）

活动房间版本沿用楼层画布和清单。每个房间在 `office_room_scheme` 另存非活动版本的家具、清单与对应的空间快照。切换与清空选品持有同一个楼层事务锁并轮换 `schemeToken`，拒绝计划切换前发出的画布和清单写入。 切换到其他槽位前，服务端在楼层写锁内复核当前房间的锁定状态。全案清单禁用锁定房间的方案切换并提示先解锁。

个人商品组合记录主库商品、变体和数量。应用时重新核验可见性、报价、品类与毫米尺寸，只填充已确认的空闲家具模块。正式确认在 `office_proposal_confirmation` 保存楼层修订、空间与选品快照。正式生图记录带 `confirmationId`，输入变化或确认失效后，任务记录保留为历史。

2026-12-17 房间方案扩展为 Plan A/B/C（FLOW-010）：每个房间仍只有当前激活槽使用楼层画布和清单，`office_room_scheme.inactive_json` 保存其余槽位的 `A/B/C → Slot` 映射；启动迁移把旧版单个非激活 Slot 读取为映射，数据库约束允许 A/B/C。新槽按 A→B→C 顺序创建并复制当时激活方案，切换时保存当前槽、恢复目标槽并轮换方案令牌。`room-scheme` 的 `State.slots` 返回已创建槽位，`room-scheme/slots` 的 `Slots.bySlot` 返回各槽家具摘要；旧 `alternativeSaved`、`active`/`inactive` 字段保留兼容。方案选择确认/取消校验当前激活槽，确认后禁止切换，楼层正式确认门禁不变。见 [FLOW-010](tasks/FLOW-010-plan-c.md)。

2026-12-22 起，非激活槽的排版约束快照同时记录有效消防净空矩形，使用与后端确认相同的毫米边界，并排序去重。切换时按当前共用房间的约束核对目标槽，发生变化时保留家具与选品并将排版置为待复核。旧槽缺少净空字段时按空约束比较，当前存在有效净空时切入后需重新确认。设施名称、显隐与历史提示型净空不影响此比较。详见 [SE-R08](tasks/SE-R08-fire-clearance.md)。

2026-12-11 空间的 `note` 仅表示需求描述，可选 `customerComment` 独立表示客户批注。批注使用 `version + blocks` 保存普通文本和商品引用，商品块含稳定 `mentionId`、`productId` 与插入时的 `productName`；显示编号按块顺序派生，不作为商品关联键。批注随画布 `objects_json` 持久化，正式确认另存于 `rooms.{zoneId}.customerComment`，不进入效果图场景；旧画布无该字段时按空批注处理，无需数据库迁移。

批注写入使用 `PUT /api/v1/office/floors/{floorId}/spaces/{zoneId}/customer-comment`，参数为 `baseCanvasRevision`、`schemeToken`、`customerComment`。后端在楼层写锁内对照当前画布，修订或令牌已变更时返回冲突。画布修订变化使此前的方案确认转为历史。项目清单 CSV 预览与下载使用同一楼层确认 ID，服务端在生成清单前后复核；核价沿用请求时的当前商品价格。

产品方案的个人组合列表、编辑草稿、待保存版本和逐组合写队列由 `product-bundles` Pinia store 统一持有。收起卡片、切换来源或站内切页不丢弃草稿；请求期间的新编辑按返回的修订继续串行保存。应用入口直接读取同一份待保存状态，不能应用旧数量。会话切换清空状态并丢弃旧响应；组合条目按服务端 `available` 显示失效状态。

组合列表及保存响应为可用条目提供可选展示单价 `unitPrice`。本地商品按所选变体读取参考价，公共商品使用当前目录售价。两处组合明细共用该单价，组合快照沿用原字段。

2026-12-04 收藏与组合明细的单件商品统一为「只读匹配预览 → 用户确认 → 绑定」：新增 `POST /api/v1/office/floors/{floorId}/room-scheme/preview-targets`（`EDIT` 权限，校验 `revision + schemeToken`、空间复核与排版确认），请求携带 `zoneId/rspuId/variantId/targetIds`，逐家具返回品类、毫米尺寸、推荐宽深范围、待选状态、匹配结果与原因。品类与尺寸复用 `OfficeFurnitureRelevance` 和 `OfficeProductMatching`（各轴不超过预留、不小于预留减 500 mm，允许 90° 旋转）。预览不写画布、清单或购物车，本地规格失效不回退公共主库；正式确认仍走 `module-products`，由后端重新核验权限、版本、商品与同组目标。前端只有对应规格预览成功后才原子替换 `variantId` 与预览；忙时改选目标使旧预览失效。有效目标规则：存在待选成员时只预览、展示和确认待选成员，全部已选才允许整组替换。整组组合应用仍走 `batch-preview`，家具几何不变，无数据库变更。

## 6. 几何约束与版本失效

最新用户纠正（2026-10-20）：参考图只固定局部样式，不固定整张示例的总数量。实际排数/列数与横纵方向由场地轮廓、保留家具、预留区域、间距和目标人数计算；完整对坐/T/C/十字最小单元可以重复或整单元跳过，不拆坏样式。当前规则为 `2026-10-adaptive-reference-v5`，实例记录 `layoutClusterId`；下方 v4 固定示例数量描述是历史记录。详见 [LAYOUT-016](tasks/LAYOUT-016-space-adaptive-reference-layout.md)。

2026-10-20 参考图约束：四类职员桌/屏风预设使用 `2026-10-reference-v4`，完整组合的方向、镜像、件数固定，组内紧贴；目标人数不能截断组合，空间不足不能减组。会议桌椅推荐保持独立。预览/应用/方案平面使用同一实例变换及座席示意；旧布局必须显式应用更新，详见 [LAYOUT-015](tasks/LAYOUT-015-exact-reference-presets.md)。

- 多边形有效、非退化，面积为正；不存在未经处理的自交、跨房间重叠或不合理共边。
- 家具的旋转后完整占地应位于所属空间可用区域内，不能仅检查中心点或 AABB。
- 门口、通行区、柱及禁放区以世界单位参与检查；规则数值随任务定义，不能写在显示像素里。
- 保存几何变更时更新修订与派生值，并使受影响确认/布局/推荐/渲染状态失效。
- 缩放和平移属于视图，不更新几何版本。
- 原子化保存相关几何、版本与失效状态；版本冲突明确反馈，不能静默覆盖其他版本。
- 楼层排版入口原先采用整层复核门禁（2026-11-06，FLOW-004）：canEnterLayout / 后端 requireLayoutReady 核验可靠单位、ID 和可计算轮廓之外，前端 layoutEntryBlocker 与服务端 saveCanvas 进入转换还要求全部空间持有有效 reviewConfirmation（CONFIRMED）；识别候选保留来源提示；超容差边界重叠阻断复核与排版，旧凭据不能豁免。核对页提供「一键复核」批量确认。详见 [FLOW-004](tasks/FLOW-004-review-gate-and-batch-confirm.md)；[FLOW-002](tasks/FLOW-002-advisory-space-review.md) 的提示口径已被取代，其未知比例/无效轮廓拦截结论保留。
- 草稿可包含待解决问题，确认快照必须通过阶段校验；后端不能只信任前端按钮是否禁用。

2026-10-29 office_canvas 空间复核确认（SPACE_REVIEW，FLOW-001）：`POST /api/v1/office/floors/{floorId}/spaces/{spaceId}/review-confirm` 以严格 `baseCanvasRevision`（须等于服务端当前修订）+ 项目成员访问 + 空间几何有效（`OfficeCanvasReviewPolicy.requireZoneValid`：毫米单位、≥3 顶点、无退化边/自交、正面积）为前置，由服务端在空间对象写入 `reviewConfirmation` 凭据（`status=CONFIRMED`、`confirmedCanvasRevision`、`confirmedByUserId`、`confirmedAt`）并追加新画布修订；几何未变的重复确认幂等返回、不增修订。确认时服务端保存几何白名单快照（`id/zoneType/reviewUnit/mmPerSourceUnit/actualWidthMm/actualDepthMm/polygon/x/y/w/h/obstacles`，名称/备注/颜色不影响确认）；此后每次 `saveCanvas` 由服务端重建凭据——无服务端记录的一律剥离（客户端不能伪造确认状态）、白名单几何变化转 `STALE`、改回与快照一致恢复 `CONFIRMED`（数字按数值等价比较）。该确认独立于排版确认与方案确认；普通 `saveCanvas` 仍按客户端递增修订，全量保存的严格版本锁留待后续评估。见 [FLOW-001](tasks/FLOW-001-spatial-confirmation.md)。

2026-11-06 起该确认从可选项转为进入家具排版的门禁（FLOW-004）：新增 `POST /api/v1/office/floors/{floorId}/spaces/review-confirm-all` 一键复核全部空间（同一事务逐签、已确认幂等跳过、不满足确认条件的空间逐个返回原因、有新增确认才追加一个修订）；服务端在 `saveCanvas` 的「总览 → 排版」进入转换上强制 `requireSpacesReviewConfirmed`（凭据先经服务端维护再判定，伪造无效），排版模式内的继续保存不受阻，读取已存排版稿时凭据失效降级回总览；前端 `layoutEntryBlocker` 统一约束页脚按钮、URL 直达、刷新恢复与 store 入口。核对页空间徽标统一为单一口径：需修正（几何/比例问题）/ 可用（已确认）/ 复核失效（STALE）/ 待复核；超容差重叠显示「需修正」并计入待复核；继承修正等来源信息保留为提示行。见 [FLOW-004](tasks/FLOW-004-review-gate-and-batch-confirm.md)。

2026-12-07 PR #60 修复：`requireSpacesReviewConfirmed` 在排版进入、方案确认等阶段入口重新核验当前楼层重叠关系。画布读取将重叠的旧 CONFIRMED 凭据投影为 STALE，读取不落库；正常保存和批量复核将该失效随画布修订落盘。批量复核先校验再判断幂等；仅有凭据失效时也新增一次修订，重复失败不增加修订。未移动的邻室同样失效，空间几何和来源快照保留；草稿编辑继续允许暂存待修正几何。前端待复核统计同时检查几何，使旧凭据不会隐藏一键复核入口。详见 [FLOW-004](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-07-pr-60-合并与旧凭据重验)。

2026-12-16 PR #106 将入房复核收窄为当前房间。前端 `zoneEntryBlocker` 与后端目标空间复核凭据检查用于入房，跨房间重叠在空间核对中提示。项目清单的单空间和分组确认沿用单空间几何校验，正式方案确认仍检查全部房间的服务端复核凭据和排版。原图摆位在发起底图请求和接受异步结果时检查当前房间、图纸版本及方案作用域。房间方案切换、创建与清空选品在右侧栏操作，保留现有事务锁和方案选择锁定。详见 [FLOW-009](tasks/FLOW-009-room-editing-regressions.md)。

2026-12-16 PR #102 以库内原始画布模式判断进入排版和继续保存。设计复核快照绑定轮廓、比例和用途，建筑标注仍纳入排版和方案几何快照。柱形剔除一次提交实际裁剪的房间，仅这些房间的排版确认失效。外开门径向边采用 0.001 mm 的有限墙段贴附容差，换向贴墙失败时保留原门洞。见 [合并及验证记录](bug-records/BUG-002-space-review-design-save-gate.md#2026-12-16-合并与评审修复)。

## 7. 当前迁移重点

空间核对总览内联手动画区：`SpaceReview` 的「新建房间」工具逐点描出新空间多边形，经 `store.addDrawnZone` 建为正式 ZoneObject（`source: user_annotation`、`geometrySource: manual_geometry`、`evidenceKind: MANUAL`）。无图纸的空白画布直接以毫米建空间（默认视野 12000×8000mm）；已识别但未校准的底图上以源单位记录，随两点校准统一换算；已校准毫米场景按世界毫米存储。画区分形状模块与逐点描两种方式：矩形/L 形/U 形模块拖出包围盒一次生成轮廓（`sketchShapePolygon`），支持旋转角度输入（绕包围盒中心，屏幕顺时针为正，毫米场景按坐标系取反符号；端点先取整再旋转以保持直角），毫米场景自动取整 100mm；逐点描保留沿墙精描。画区与描边/编辑共用同一相机逆变换，支持撤销、Esc 取消与改名（SpatialInspector）。已画空间可在选择工具条输入角度旋转：`store.rotateZone` 绕面积质心旋转存储环（Y 向下坐标系正角即屏幕顺时针），建筑约束同步旋转并经 zoneLayoutProblem 校验，旋转后非轴对齐矩形停用宽/深数值编辑、保留异形轮廓。独立 `/manual-canvas` 手动布局沙盒页已删除（页面、组件、store 与专用相机移除，共享家具模板/图例类型保留）；旧图纸识别页的「手动画图」入口与 `store.startHandDrawing` 已随 UPLOAD-006 下线；无图纸楼层直接进入空间编辑画布，用工具栏「新建房间」逐点或形状模块绘制（无图纸空白画布默认毫米）。

本轮 `/canvas` 的空间核对使用 `SpaceReview` / `SpatialCanvas`：来源范围和设计多边形共用相机，矩形毫米编辑与异形顶点拖动更新 polygon，面积从几何派生。旧 `CanvasBoard` 保留给单空间排版，仅渲染当前 designZoneId 的空间、家具及显式归属的局部内容；原始图纸按同一来源到毫米变换作为可调透明度对照层显示，不单独适屏或改变几何。柱、门洞、窗和禁放区统一在布局选品中创建与编辑，空间总览不再提供建筑标注编辑入口，已有约束继续显示并参与排版避让。视图范围取当前多边形，内容偏移、指针逆变换与适屏共用世界原点；负坐标与远坐标不需平移设计数据。整层底图及全部空间仍在核对总览展示，旧 px 草稿不会被猜测为已校准。

`DesignSpaceSwitcher` 作为当前楼层下的空间列表提供直接选择与前后切换，通过既有 `enterDesign` 更新 designZoneId/activeZoneId 并同步 URL，画布按目标重新适屏；仅清除选择、工具、逐件放置预览与当前弹窗，保留各空间家具和确认。每个楼层的空间折叠状态随工作区选择本地持久化；排版状态从现有家具/确认数据派生，无新后端接口，见 [LAYOUT-009](tasks/LAYOUT-009-design-space-switcher.md)。

2026-11-03 窗线（GEOM-015）：`WINDOW` 使用中心线作为交互/展示语义，绘制起点选最近空间边，端点投影并截取在同一有限墙段，支持斜墙；整窗移动保留长度，端点与数值编辑共用墙边投影。为兼容现有 `SpatialObstacle.geometry: POLYGON` 与后端几何校验，中心线两侧各 0.5mm 存成标注带，不表示真实窗厚；WORLD_MM/Y 向上、稳定 ID、保存/撤销/模板链路不变。窗不扣面积、不参与排版避让；旧矩形以长轴中心线显示，不自动重写原数据，编辑时转换。设计与总览显示线段；3D 将中心线投影到所属有限墙段，派生贯穿墙厚的窗洞与窗框、窗扇、玻璃、把手和窗台。所有墙段统一采用 2800mm 示意高度，窗户只改变洞口、不改变任何墙段高度；窗高 1200mm、窗台高 900mm 仍为渲染估计，悬停明确标示，未新增实测高度或持久化开口字段。3D 派生几何不改写空间、原窗标注或家具。见 [GEOM-015](tasks/GEOM-015-window-openings.md)。
2026-11-03 工位桌椅配套：`furniture3d/workstationSeating.ts` 共用直线/L 型工位椅位参数；`WhiteModelScene.workstationSeats` 为职员/主管/高管工位派生默认配椅。直线椅位延伸在既有 560mm 预留内，L 型椅位位于缺口，镜像与旋转随工位变换；目录 L 桌的 3D 台面/侧翼同步采用 2D 轮廓参数。独立椅按最近椅位一对一匹配，仅用于渲染去重（阈值为 max(650mm, 椅宽, 椅深)），不形成业务绑定。默认椅作为工位模型子对象，点选/移动/旋转与桌体共用实例 ID；它是 2D 组合图例的示意补全，不在查看预览时新增实际家具、商品引用或数量，也不改变原净空复核/确认规则。独立椅仍保留自身业务实例。见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。
2026-12-24 3D 键盘导航与家具移动：`WhiteModelPreview` 在 Viewer DOM 范围内响应 W/A/S/D 键（Shift 大写键帽同样生效），不注册全局移动监听；相机右向量投影到设计平面，经 `furniture3d/keyboard.ts` 换算为毫米位移。未选中家具，或处于装修预览/只读模式时，WASD 把相同水平位移同时应用于相机与 `controls.target`（默认 100、Shift 500、Alt 10），保持两者 Y、观察方向和距离，不写设计数据。可编辑且选中家具时，WASD 按默认 10、Shift 100、Alt 1 微调实例（坐标精度 0.01mm），使用已有 `moveFurnitureGroup` 校验/撤销快照/同空间确认失效与保存链路，Ctrl/⌘+Z 调用 store.undo。编辑控件、商品弹窗与拖动期间不响应 Viewer 移动键；方向键不再移动，几何、商品引用与旋转含义不变，关闭 Viewer 后无残留移动响应。见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。
2026-11-03 门洞立体效果：3D 从 `DOOR_CLEARANCE` 扇形的铰链与两条径向边匹配有限墙段，两端距墙不超过示意墙厚 120mm 时派生落地门洞、门框与开启 90° 的门扇，门宽和开启侧沿用标注；不自动改写原净空扇形。远离墙面的净空区仍作为地面标注展示，不推断实体门。门高 2100mm 为渲染估计（悬停标明）；墙体统一 2800mm。`wallGeometry.ts` 复用已有 polygon-clipping，对墙立面扣除门窗矩形，再按外环/孔洞拉伸，兼容落地边界和交叠开口；不新增持久化字段或修改避障/确认规则，见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。
空间核对的自由变换以设计顶点为输入，八点框只提供变换控制，不替换凹多边形。平移、缩放和单边推拉经 `contourTransform` 计算，同一 `updateZonePolygon` 校验及保存；拖动预览与抬起提交分开，视图缩放仅更新相机，见 [GEOM-007](tasks/GEOM-007-free-contour-transform.md)。

轮廓顶点拖动以同一轮廓的其他顶点及原坐标作为横纵对齐参考；吸附距离为 8 个屏幕像素，按当前相机缩放换算到场景坐标，与业务几何校验的毫米容差分开。单击不改几何，删除顶点至少保留三个点并复用轮廓有效性校验；手柄置于空间填色与尺寸标注上层。保存、取消、撤销及下游确认失效沿用原流程。
兼容数据仍通过 `ZoneObject` 的可选 `reviewUnit/sourceAnalysisId/sourceYAxis/sourcePolygon/mmPerSourceUnit/evidenceKind` 和 Office Canvas JSON 保存。图像坐标 Y 向下；CAD 原始范围 Y 向上，导入时把设计副本转为 Y 向下并记录 sourceYAxis，原始 FloorPlan 不改方向。渲染适配到 WORLD_MM 时统一翻转 Y。
当前单位模块共享 `manualFurniture` 可见目录与 `ManualFurnitureGlyph`；新实例使用 `furnitureTemplateId` 记录家具图例，`productId` 保留兼容字段，未绑定商品时为空串。模块规格及实例宽深采用毫米，沿边旋转的占地与物件实际宽深分别处理；旧商品绑定实例只做显示适配，不重写保存数据。
自定义模块为 `CustomOfficeModule`，独立 UMOD ID 与共享 `glyphTemplateId` 分开；目录存于当前浏览器 `customModules` 配置，界面明确本机范围，未新增团队共享服务。已摆实例携带不可变 `moduleSnapshot`，使用既有画布 JSON 保存，即使目录被编辑、移除或另一个浏览器没有本机目录，也按原快照渲染。逐件放置状态不持久化，位置使用画布世界坐标逆变换，按完整旋转外包占地校验实际轮廓、离墙和与已有家具间距；成功仅追加当前空间实例，使该空间排版确认失效，不替换其他家具。选中删除与快捷键使用同一可见对象检查和 store 删除路径；删除家具后只取消该空间剩余家具的排版确认，保留其他空间及目录，沿用画布撤销/持久化。目录删除提供独立的最近一次恢复入口，不混入画布几何撤销。
单位图例排版由 `officeAutoLayout` 按当前多边形计算；自动模式比较横纵多排，保留可调排间/离墙/同排距离，家具外包占地加离墙范围必须包含于房间轮廓，沿边跳过相互重叠候选。`layoutSettings` 随实例保存用于参数刷新/撤销恢复，修改参数只预估，主入口固定调用 auto，手动模式使用独立应用按钮。当前件数与预估件数分开，按图例、实际宽深、旋转及占地位置判断是否已经应用；应用反馈取实际实例数量，几何变动后旧成功提示失效。应用时替换当前空间家具并清除其布局确认；旧商品排版入口仍兼容。算法为启发式候选比较，不保证全局最优，也不代替建筑层避让和服务端完整方案校验。

新建排版的同排列间距初值为 0 mm，排间净距/离墙初值为 900/0 mm；旧实例继续恢复其已存设置。面对面/背靠背的组内中缝分别保存为 `faceGapMm`/`backGapMm`，旧实例的 `pairMm` 仍兼容读取；中间通道使用 `aisleMm` 作为连续中央净空。单排靠上侧，背靠背背侧相接，面对面朝向相对，中间通道两侧朝向通道，沿边在不重叠前提下按上/下/左/右布置。新增错位排和中间通道等方案仍使用相同多边形检查，不把可调整初值视为建筑规范。
这不是完整 DesignScene 协议迁移：旧排版间距、异形边界与碰撞规则等仍未全面重写；整体不可变确认快照、写队列与冲突处理待完成。后端旧确认路径已保留 polygon，空间核对的进入排版门禁新增后端几何/状态检查。实现与模拟证据见 [GEOM-003](tasks/GEOM-003-space-review-workbench.md)。
首期复用 `/api/v1/floor-plan/**` 与 Vue/SVG，先贯通 GEOM-001/FLOW-001 的单房间保存恢复/确认闭环，同期验证 RECOG-002 真实识别质量，再扩展 GEOM-002 复杂编辑；不以更换 PixiJS 为前提。
来源和设计修订分别存储，固定键/快照/回执/迁移模型见接口存储附件；实际 SQL 尚未实施。
家具布局及后续完整业务阶段在该闭环之后推进，不因文档中定义模型而视为已实现。
迁移旧草稿时记录旧坐标类型和比例可信度；无法可靠还原真实尺寸的草稿标为待校准，不能猜测成已确认毫米数据。
保留兼容读取或显式迁移路径，按任务逐步替换，避免一次性重写整个项目。

### 家具模块决定排布，空间用途只建议（LAYOUT-017）

家具模块目录是唯一家具选择入口；productStyleId 由模块及自定义模块 glyphTemplateId 派生，arrangementPresetId 仅允许该结构的兼容方式。房间用途不限制家具，也不用于推断目标计数。自动组主模块 layoutContext 为 meeting 时按实际椅子计座位，workstation 时按桌计工位，other 时按同模块实例计件数。现有 targetSeats 字段据该上下文解释为目标人数或件数；预览、应用、刷新、前后端确认一致。空间用途建议与选品可用性分离，见 [LAYOUT-017](tasks/LAYOUT-017-module-selection-and-space-advice.md)。

### 排版参考测量与相机旋转（LAYOUT-018）

排版标注从实际/待应用家具的旋转外包占地派生；离墙距离以实际 polygon 射线相交求得，组间距使用共截面的最近相邻家具，紧贴模块不算通道。预览携带 replaceIds，用于排除即将替换的自动组，同时保留人工家具；拖动期间测量当前拖动几何。所有数据为毫米，椅子图例仅示意、不会添加实例。视图角度留在页面相机模型，CSS 变换与指针逆变换共用中心、角度、zoom、屏幕 pan；适屏按旋转范围计算，旋转不触发设计保存或确认失效。见 [LAYOUT-018](tasks/LAYOUT-018-reference-dimensions-and-view-rotation.md)。

画布将毫米锚点经同一相机投影到固定视口，在屏幕像素中绘制标注和选品角标，平移由覆盖层整体应用。外接尺寸、离墙距离和选中家具宽深在低倍率保留显示，组间净距按投影空间大小隐藏文字。见 [LAYOUT-012](tasks/LAYOUT-012-layout-dimensions.md#2026-12-14-pr-99-合并修复)。

### 效果预览的商品外观附件（RENDER-003）

生图从已保存家具 productId 核验可用商品并读取商品库本地图片，P编号映射家具清单序号，最多两张商品板加布局图。图片缺失/商品失效在供应商调用前阻断。不可变商品附件存于预览 snapshot_json.renderProductReferences，响应拆为 productReferences 与 productImagesUsed，几何 snapshot 投影仍与客户端一致，不引入迁移列。任务保留原图摘要与已发送参考板，旧任务不能冒充使用商品照片；未选品概念预览保持可用。见 [RENDER-003](tasks/RENDER-003-selected-product-image-references.md)。

RENDER-004 更新：RenderProductReferences 按有效商品的 rspuId 从 image_assets 读取公共/当前变体图片，主图优先、内容去重、每款最多 4 个角度；每款参考块合图后仍限制为两板。版本 selected-products-multiview-v2，保存每张来源与摘要及实际使用张数。provider 第一张图片改为 RenderSceneGuide 的无文字立体代理图，原 referencePng 仅供平面核对；实际引导 URL 随任务保存并响应 layoutGuideUrl。正向与负向提示共同限定完整场景，不能将图纸或清单绘入场景。见 [RENDER-004](tasks/RENDER-004-multiview-products-and-scene-guide.md)。

RENDER-005 更新：RenderLayoutContext 从不可变当前设计计算多边形净面积、旋转外包离墙/相邻净距、主模块行列与朝向，并按项目/空间稳定 ID/来源修订/图片摘要关联原识别记录。原始轮廓不覆盖用户几何，来源不可用可降级，门窗未知明确标记。汇总提示替代逐件大坐标清单；RenderSceneGuide 支持 L 型与镜像。测量存于服务端附件、响应 layoutContext，客户端 snapshot 投影包含排版角色/分组/设置及来源比例字段。见 [RENDER-005](tasks/RENDER-005-physical-layout-context.md)。

RENDER-009 更新：RenderFurnitureBindings 从后端校验后的scene统一分配逐件F编号和按productId共享的P编号，方位由旋转外包中心与房间边界计算。RenderSceneGuide 保留45°几何；生图输入使用无文字结构图，内部审核另存带F标签版本。RenderProductReferences 将无P文字参考板按商品组顺序映射到F家具；2D工具栏和3D白模AI入口均只提交ISOMETRIC，不再上传白模相机截图，历史whiteModelView仍可读取。生成PNG后由RenderProductAuditService和QwenVisionClient做一次非权威性视觉核对，qualityAudit写回snapshot_json附件；SUCCEEDED不等于商品精确还原，不自动重新生图。静态提示词实验进一步将通用画质提示与空间数据分离：生图文字不携带毫米尺寸、商品规格或旋转角度，真实数值仍保存在任务附件；固定使用简洁的照片级3D室内效果图品质提示。见 [RENDER-009](tasks/RENDER-009-furniture-product-bindings.md)。

## 生图前商品视觉理解与建筑标注（RENDER-010，实验）

`experiment/render-product-agent` 在不改变 RenderPreview 三个 API 和手动生成方式的前提下，加入商品视觉档案。`ProductVisualUnderstandingService` 只输出经硬校验的商品可见证据；`RenderReferencePlanner` 决定实际选图；`RenderPromptCompiler` 决定哪些外观描述可以进入最终提示词。档案按商品/变体、原图哈希、视觉模型和协议版本缓存，任务快照保存实际档案和选图。失败回退静态 v6，不自动重试生图。

`RenderArchitecturalOpenings` 是后端唯一门窗贴墙计算，`RenderLayoutContext` 的事实、`RenderSceneGuide` 的洞口和生成后建筑审核共同读取它。门窗高度仍是示意估计，未解析门洞不成为生成事实。详见 [RENDER-010](tasks/RENDER-010-product-visual-agent.md)。

白模和效果图结构参考使用房间净高作为墙顶。窗的估算窗台高为 900 mm、窗顶为 2100 mm，门扇和门洞的估算顶高为 2100 mm。开口顶高取估算值和墙顶中的较小值；顶高没有超过底高时跳过开口与对应立体构件，效果图清单保留未解析记录。

独立门洞 `DOOR_OPENING` 以沿墙中心线的实际毫米长度计量。创建、尺寸编辑、服务端画布写入、白模和效果图清单共用 10 mm 下限，墙端恰好达到下限的开口保留完整长度。已保存的旧短门洞可以读取及修正，渲染时保持未解析。门扇旋转和镜像用原半径校验有限墙段、相邻墙和窗，放不下时保留原几何与排版净空。详见 [PR #117](tasks/GEOM-021-building-component-editing.md#2026-12-17-pr-117-合并修复)。

RENDER-010 2026-11-24 更新：新生图任务的首图、页面核对和生成后审核统一使用带 F 编号的 RenderSceneGuide，商品参考板绘制 P 编号，提示词逐件携带 F→P；平面图仍仅供人工核对。商品理解升级为 product-visual-profile-v2/reference-understanding-v2-target-audit，system 固定“商品构成→目标识别→参考适用性→目标外观”职责，user 携带动态商品记录。套组必须显式报警；可靠目标框经 RenderSubjectCropper 确定性裁剪后才可进入生图，无法可靠定位时阻断，目标裁剪不等于像素级分割且必须保留人工复核提示。原图与生成图摘要、目标框和隔离方式写入 manifest，缓存按新协议失效，历史快照不回填。详见 [RENDER-010](tasks/RENDER-010-product-visual-agent.md#2026-11-24-fp-显式生图与商品目标隔离跟进)。

## 三图空间控制与位置几何审核（RENDER-011，实验）

v9 曾将带F的图1/图2送入生图；真实样本出现编号和椅子复制后，v10 改为无F编号的45°结构图和平面控制图，带F白模只供审核，图3仍为带P商品板。`RenderSpatialControl` 统一世界毫米、`z=0`地面轮廓和两套`0～1000`投影坐标；`RenderLayoutSemantics` 从坐标生成两排直线、顺序、间距、旋转和头尾关系，视觉智能体不得决定这些事实。`RenderGeometryAuditService` 不再向观测模型提供预期数量或坐标，只要求其从结果图穷举实例；随后由 `RenderGeometryMetrics` 独立进行一对一匹配，计算中心偏移和地面IoU，类别不覆盖几何。所有输入、映射和审核保存在原任务快照，不新增映射表，不自动重试收费生图。详见 [RENDER-011](tasks/RENDER-011-spatial-layout-control.md)。

## Gemini 装修选品商品框（RENDER-035 / RENDER-036）

自 [RENDER-040](tasks/RENDER-040-vision-models.md) 起，`VisionModelRegistry` 按协议工厂和独立实例配置注册识图模型。`VisionModelResolver` 按 ID 校验可用性。`OpenAiVisionModel` 接受提示词、有序 PNG、温度、输出预算和推理参数，只解析正常结束的 JSON 对象，返回 `VisionResult` 或脱敏的 `VisionFailure`。新协议实现 `VisionModel.Factory` 和 `VisionModel`，无需改定位逻辑。该目录与生图和图纸识别相互独立，质量审核仍由 Qwen 执行。

`RenderProductLocationService` 每批次通过 `RenderLocationModelResolver` 解析一次[定位实例](render-configuration.md#家具定位-vision-模型)。默认绑定 Hydrogen 实例，与内置 Nano Banana 生图和 Gemini/GPT 图纸识别共用 `rsdp.open-ai-gateway`。各入口按用途选择模型，连接解析集中处理新旧中转站配置的优先级，百炼使用自身的配置。显式将定位实例 ID 设为空时，沿用 [RENDER-037](tasks/RENDER-037-gemini-product-location.md) 的生图网关匹配。定位业务负责双图顺序、整图与局部预算、提示词和 `items` 数组校验。每次调用在 `requests` 保存来源、目标数、预算、请求推理强度、耗时、实例 ID、协议和可用的模型、请求 ID、HTTP 状态、结束原因与 Token 统计，失败附 `reason`；`model` 未从上游返回时回退为请求名，配置解析或图片预检失败也记录已知的实例 ID 等基础字段。整图失败经 `locationError` 返回，已有有效框时诊断写入 `failedLocation`；补查失败只在对应补查记录报告。诊断不保存请求正文、原始响应或推理文本，不增加数据库列。

仅 Gemini nano-banana-3 的 `DECOR_PRODUCTS` 新任务在现有装修底图 Three.js 导出中，采用与生图一致的透视相机额外离屏绘制家具 instance ID mask，输出完整家具清单的 `VISIBLE / NOT_VISIBLE` 及 0～1000 归一化预估矩形。家具实例 ID 由权威已保存场景验证，框不作为设计几何或商品绑定事实。后台快照在 `productHotspots` 保存商品绑定和预计矩形。

生成 PNG 后，有投影清单的新任务在有界 `VisionTaskExecutors` 分别执行质量审核和定位。审核看结果图、F 图与商品板；定位仅看结果图、F 图及实例类型清单。`product-hotspots-v2` 中的 `VISION_FULL / VISION_REGION` 均来自实际成图，`identityStatus` 只表示 F 实例对应关系，不代表款式通过。IoU、中心偏移和面积比用于区分 `LOCATED` 与 `CANDIDATE`，不能用投影替代观察。密集场景按未解决目标所在象限补查，按裁切实际像素边界回映到 `IMAGE_1000`。无框、非法框与最终冲突只进清单。原始观察、请求统计和未展示原因见 [RENDER-036](tasks/RENDER-036-product-location.md)。

`qualityRun / locationRun` 分别保存批次和截止时间，独立返回 `auditPending / locationPending`。任务写入按楼层、任务 ID 加锁，核对成功状态、结果地址、内容哈希、对应批次和截止时间，读取最新版 `snapshotJson` 后合并。手动重定位使用原任务的图片、F 编号图与家具绑定，成功后保留 `previousProductHotspots`，无新框时保留旧结果并记录失败原因。旧版 `VISION_VERIFIED` 照常可读。无定位快照的历史任务不自动计算。

[RENDER-041](tasks/RENDER-041-model-access-hardening.md)：无投影时的普通审核也在事务外执行。锁内比对成图、内容哈希及成功状态，仅合并本次新增且未被并发更新的 `qualityAudit`、`instanceAudit`、`geometryAudit`；保留排版替代结果成对写入，不能覆盖新审核或定位。旧图缺少请求模型名或提示词模式时，仅用原 Nano Banana 实例 ID、装修来源、底图、对应编号图、商品板和可核对绑定判定资格，不推翻明确冲突的元数据。定位实例先解析再读图，读图失败保留已知诊断，不记录原始异常或伪造远程调用数据。

排队的标准多图通过内存中的不可变上下文恢复原操作人，不在公开结果或幂等哈希中增加账号。领取后核对有序参考图摘要，事务外复核目录；正式任务检查全案，概念预览只检查目标空间已选商品。随后按楼层锁、任务行锁顺序核对编辑权限、目标设计、正式确认和执行租约，经核验才在事务外提交。单独变化的其他空间不使概念任务失效。已发出的请求不可撤回；迟到的结果沿用原快照及历史判断。

质量审核可在原成图与参考图仍在时单独重试。已有有效结论时拒绝重复审核，排队前按任务行锁登记 `qualityRun`，执行与回写分别核对原图和批次。`qualityAuditPending` 单独报告质量审核状态。普通成图的逐件审核和几何审核按字段合并到当前快照。生图、定位和质量审核的网关记录只暴露主机名。详见 [RENDER-042](tasks/RENDER-042-quality-audit-retry.md)。

图片与定位框 SVG 共用 viewport 和 zoom/pan transform。按家具实例 ID 锁定的框优先于悬停预览，独立于商品详情面板。圆点按成图观察框换算为屏幕像素，在框内避让。每个可见圆点默认附带一张价格卡片，跟随圆点移动并在可见区域内避让；隐藏卡片不改变圆点与定位框。均不换算为无限画布毫米，不写回项目和下游确认。无定位快照的历史任务与其他生图模式不渲染标记。

[RENDER-038](tasks/RENDER-038-product-markers.md) 的名称、变体、图片和 mm 尺寸仍取自成图快照。右键圆点或卡片与商品清单共用同一快照详情面板。卡片单价仅按定位项的 `productId` 精确匹配当前楼层已加载的授权目录 `Product.id`，读取 `price`，不是生图时的历史价格。直接进入效果图优先按楼层选品和购物车执行 `selectedOnly=true`，底部家具栏与价格卡片使用同一份核价目录；离开效果图时按需补齐完整目录。浏览器恢复前台保留已显示价格并静默核价，上海跨日立即撤掉前日价格和在途响应，核验失败后显示待报价而非旧价。监管视图、楼层切换中、规格缺失或无有效单价时显示「待报价」，首次查询时显示「核价中」。

## 六模式提示词契约（RENDER-034）

2026-12-27 [RENDER-034](tasks/RENDER-034-structured-render-prompts.md) 更新历史实验实现：`RenderGenerationPolicy` 按请求、模型能力和有效选项确定模式及 `RenderPromptPolicy`；`RenderImagePrompt` 核对实际底图来源、平面图角色及商品板映射。`RenderPromptCompiler` 统一编译最终文本，`RenderVisualTaskPrompt` 负责环境与软装。自动构图按实体墙表现；锁定机位时只保留输入已有剖视。装修上下文不等同于四图能力。

技术与精简文本共用 `RenderSpatialControl` 的逐件布局事实。只有唯一归属且几何支持时才输出桌椅关系，其他座椅按房间平面外框左上角的毫米偏移和布局旋转描述。语义不反写设计几何。请求内容哈希保留原 `RenderGenerationOptions.manifest()`，实际版本由 `Plan.manifest()` 落库；单图不生成实验记录。私有 `promptMetadata` 与正向正文一并保存，后台不按新模板重编译历史任务。见[生图配置](render-configuration.md#提示词编译与保存)。

## 提示词与参考图对照实验（RENDER-012，实验）

RenderGenerationOptions 显式定义 A/B/C/D/E；缺省使用正式 E（完整技术提示词＋Direct）。RenderVisualTaskPrompt 从同一 RenderLayoutSemantics 结构化事实生成无坐标 JSON 的精简任务，Java 仍保存完整空间事实。C 只从生图输入移除平面图，审核继续使用；D/E 使用 prompt_extend=direct，其中 E 保留 A 的完整技术提示词。实验参数、seed、实际图片角色与哈希进入原任务快照并参与幂等，不新增表、不自动批量收费生图。任务快照另存 generationTiming 时间戳，接口计算准备、提交、服务生成和图片下载耗时，页面实时显示等待及最终耗时；Direct 改写包含在服务生成阶段，当前不能单独拆分。详见 [RENDER-012](tasks/RENDER-012-prompt-ab-experiment.md)。


2026-11-27 报价与方案快照绑定：试算返回楼层 `proposalConfirmationIds`，冻结的确认请求必须携带同一映射；正式确认在项目各楼层按 ID 排序的共同事务锁内核验有效性和确认 ID，来源写入 `office_quotation.proposal_confirmations_json`。房间选择确认/取消校验画布修订、切换令牌和目标槽，并退役旧楼层确认；删除空间留下的方案行不参与当前楼层门禁。详见 [QUOTE-002](tasks/QUOTE-002-quotation-proposal-gate.md)。


2026-11-27 个人组合条目返回明确的 `available`，读取和保存时按当前目录及会话工作区重新核验，不从名称或历史标记推断可用性。失效公共商品保留历史展示信息；不可访问的本地商品仅保留引用及数量，列表和保存响应均隐藏名称、规格和图片地址。旧组合 JSON 兼容读取，新增无效商品仍拒绝。详见 [商品库自选组合](tasks/CAT-011-self-select-combo.md#2026-11-27-合并后修复)。

2026-11-30 [CAT-016 同款覆盖与本地报价](tasks/CAT-016-local-overlap-and-quotation.md)。Office 工作区用 RSDP 审核来源映射隐藏同款公共 RSPU 的所有规格。已确认的规格映射用于定位旧选品的本地对应规格。本地参考价和目录权限开放的非重叠公共商品销售价直接进入预算和试算，确认报价与导出重新核价。方案确认与效果图场景比较忽略选品快照里的价格，兼容旧快照并保留原确认编号。历史成交价沿用确认快照。

2026-12-18 画布批量改名调用现有画布事务。完整名称按 200 个字符校验，楼层写锁内按空间结构树的最终名称检查冲突。名称互换或借用同批旧名时，先在事务内暂移旧名，再更新目标名称及结构修订。画布和结构提交成功后，前端才更新名称和撤销历史。见 [GEOM-022](tasks/GEOM-022-space-batch-rename.md#pr-120-合并评审修复)。

2026-12-22 空间结构树与画布统一同步。画布保存时结构树按 `structureSpaceId`、画布空间 ID、同名复用既有结构空间，清理已不存在于画布的旧绑定记录与旧版重复未绑定副本，保留树内新增的待画规划空间，并按画布对齐名称和功能分区。结构树删除已绑定空间会在同一事务内删除最新画布对应空间及其对象、清理或拆分选品清单行，追加画布修订并轮换方案令牌，锁定空间拒绝删除。启动迁移清理旧重复副本。详见 [SPACE-003](tasks/SPACE-003-space-structure-sync.md)。

2026-12-29 识别覆盖与空间结构。覆盖事务携带 `expectedStructureRevision`，持有楼层锁时与画布版本一起核验。覆盖或结构恢复事务返回 `structureChange`，含操作前后的楼层空间行。识别覆盖的撤销和重做将 `restoreStructure` 中的预期空间行与当前结构核对，匹配后在同一事务恢复目标空间行、画布和选品。普通画布同步保留既有空间排序。详见 [SPACE-003](tasks/SPACE-003-space-structure-sync.md#pr-143-合并评审修复)。

2026-12-22 功能分区保存。结构 PUT 沿用旧楼层分区 ID 与空间绑定。未提交原分区的平铺请求保留已有绑定，显式提交或删除原分区仍按结构树协议处理。结构 PUT 可通过 `newFunctionalZoneNames` 在同一事务中保存文档解析出的自定义分区。项目级分区改名锁定相关楼层，为受影响画布追加修订、轮换令牌，并把旧名称标为停用。空间树与手画同步当前自定义分区代次。结构保存拒绝停用分区，画布反向同步过滤停用分区和旧代次。同一识别按唯一空间 ID 继承手动分区，重新识别时要求同一图纸页的原始轮廓唯一匹配。详见 [SPACE-002](tasks/SPACE-002-functional-zone-unification.md#pr-129-合并评审修复)。

2026-12-17 空间结构并发与楼层重置。结构保存持有项目锁，并按 ID 顺序取得已有楼层的画布事务锁，再读取版本和写入节点。`office_design_project.space_structure_revision` 随楼层增删改、结构保存、画布同步引起的树节点或楼层模式变化递增。结构 PUT 仅删除显式标记的节点。单个已绑定空间可由画布删除流程处理关联几何与选品，也可在结构树删除并由后端联动删除画布空间与清单行（见 2026-12-22 空间结构树与画布统一同步条目）。结构改名追加完整画布修订并轮换 `schemeToken`，保留几何、复核凭据、模式和图纸引用。提交旧结构版本或旧画布令牌返回业务码 409。清空楼层解除画布绑定并恢复 `UNDECIDED`，只有首次添加 `space_mode` 列时才执行历史回填。详见 [WORKSPACE-009](tasks/WORKSPACE-009-space-structure-tree.md#2026-12-17-pr-107-合并后修复)。

楼层参考图两个入口共享按楼层串行保存队列，基于最新列表合入新增和删除。需求要点按原始行局部更新并区分小数点与列表编号。

2026-12-28 删除楼层平面图核对确认时的楼层、账号、图纸及空间范围，再按远端画布版本提交；原图移入当前账号和楼层的撤销缓存。空间树删除最后一个绑定空间时保存明确空白，避免重新载入旧识别几何。产品画布按当前房间的清单核对项目授权价格。径向菜单的浏览器组合和锁定按房间方案槽隔离，旧浏览器数据沿用 Plan A。精确离墙输入重新测量移动后的真实墙距，门深拖拽和数值共用所在墙段及净空规则。详见 [PR #128–#142 集成验证](tasks/INTEGRATION-128-142.md)。

2026-12-21 产品画布（SE-R10）由占位页替换为真实内容页 `/product-canvas`，URL 携带 `projectId / floorId / zoneId / slot` 并与当前楼层、房间、有效方案（`room-scheme` 激活槽与确认状态）同步。新增 `GET /api/v1/office/floors/{floorId}/product-canvas?zoneId=…&revision=…`（READ 权限），由服务端权威画布独立判定客户端修订是否未保存、目标空间复核确认与家具排版确认，返回只读标记、阻断原因与正式选品可用状态；推荐/选品入口补充 `requireZoneReviewConfirmed` 复核校验。前端整层/选品步骤入口与页面共用 `productCanvas.ts` 门禁口径，只读账号可查看并显示只读提示（后端仍拒绝其正式选品写入），未复核、待确认排版与未保存均返回一致提示。见 [SE-R10](tasks/SE-R10-product-canvas-context.md)。

2026-12-23 产品组合与上锁（LAYOUT-008）：画布径向菜单的产品组合与上锁仅保存在浏览器 localStorage，按 `storageScope` 与工作区隔离、按楼层 ID 保存（键前缀 `rsdp-office-furniture-product-groups:` / `rsdp-office-furniture-product-locks:`），不进入 `canvasSavePayload`，不写入服务端，不改变排版确认、方案指纹或后端 revision。读取时按当前家具 ID 过滤失效记录，写入保留原记录以便撤销恢复；产品组合成员旋转/镜像按各自包围盒中心整体刚体变换，其余选中项和未完整选中的手动组沿用原语义。见 [LAYOUT-008](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-23-测试补全与修复)。
