# UPLOAD-008 项目总览删除楼层平面图并清空空间

状态：已编码待验证
更新日期：2026-12-23
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Space-Clearance` 工作区（基于 `main` `2f788bcb`，已提交 `a3721672` 及后续两个 SPACE-003 提交 `e93443c8`、`6e0b9631`；评审后的补充修复与测试扩展为未提交工作区改动）
关联：[UPLOAD-007](UPLOAD-007-overwrite-zones-on-recognition.md)、[UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)、[PROJECT-008](PROJECT-008-overview-space-batch-actions.md)、[产品需求](../product-requirements.md#3-cadpdfpng-空间识别)、[架构](../architecture.md)、[开发规范](../development.md)

## 目标与验收

触发：在项目总览的「识别图纸」（`overview-recognize-drawing`）按钮下方点击「删除楼层平面图」（`overview-delete-drawing`），在二次确认弹窗中确认「删除并清空」。

结果：当前楼层（以 `floorId` 为业务隔离键的画布）的平面图（`files`）被移除，全部空间及空间内家具、泡泡图、设施和 `zoneId` 归属批注对象删除，关联空间购物车行删除/拆分，识别视图与原图当前缓存清理；`canvas/floor_plan_analysis` 历史识别记录与项目/楼层参考图保留。

范围：仅前端与模拟回归扩展，不新增后端接口，不修改 Java 或 CAD 服务。

- [x] 显隐条件：删除按钮仅当前楼层画布已初始化（`store.workspaceId === floorId`）、存在 `store.files[0]` 且具备项目 `EDIT` 权限（非文档手画楼层）时显示；无图纸时隐藏；只读成员隐藏。纵向位置在「识别图纸」按钮下方。识别图纸按钮同样增加 `v-if="hasFloorDrawing"`，当前楼层无平面图时不显示（原逻辑为显示但禁用）。
- [x] 二次确认与取消：点击打开确认弹窗，弹窗打开时禁用右下角「直接跳转到空间编辑」；取消、关闭按钮、遮罩点击与 Esc 均不发送事务，图纸与空间保留。
- [x] 清空原子性：确认后提交一次 `PUT /api/v1/office/projects/{floorId}/canvas/cart-transaction`（`mode: 'overview'`、`designZoneId: null`），`files: []`、`floorPlan: null`、无 `zone` 对象、无已删 `zoneId` 的对象与购物车行，无 `zoneId` 的楼层级公共对象（如楼层备注）保留；成功后按钮隐藏、IndexedDB 当前表 `floorFiles` 中该图纸删除、刷新后保持空态。
- [x] 异常与版本行为：存在已锁定空间（本地或远端）时拒绝并禁用确认；提交 409/冲突或本地版本在准备期间变化时不写入、保留原空间/购物车/图纸并在弹窗显示错误，之后可重试成功；远端图纸已被替换或删除时拒绝误删。
- [ ] 真实环境验证：真实后端/PostgreSQL 联调与人工业务验收尚未执行。

## 现状与依赖

- 既有 `commitCanvasCart` 调用 `PUT .../canvas/cart-transaction`（Java `saveCanvasAndCart`），服务端已校验项目 `EDIT` 权限、楼层写锁、`expectedCanvasRevision` / `expectedCanvasVersion` / `schemeToken` 并发 CAS 与 `OfficeCanvasCartPolicy`（禁止残留已删空间的选品/关联对象），并调用 `syncFloorFromCanvas` 解除结构树 `canvasZoneId` 绑定、使方案确认失效。
- 既有 `planZoneDeletion(objects, cart, deletedIds, createUuid)` 已处理删除空间、删除 `zoneId` 归属对象、按共享选品拆分/扣减购物车行并生成撤销恢复数据。
- IndexedDB `loadFloorFile` 在当前 `floorFiles` 无记录时会回读 `floorFileBackups` 备份表，因此删除前把原图备份到备份表再删当前表记录后，画布 Ctrl+Z 撤销恢复 `files` 仍可读取原图。
- 不使用 `POST /projects/{id}/reset`（`resetProjectData`）：它硬删全部画布行与房间方案并重置画布历史，无法与本地撤销栈、选品事务 CAS 及保留楼层级备注/参考图的要求一致协作。

## 实施步骤

- [x] `frontend/app/stores/office.ts` 新增 `clearFloorDrawingAndSpaces`：等待并落盘未保存草稿、拉取最新远端画布与购物车核对图纸身份与锁定空间，基于远端快照执行 `planZoneDeletion` 与 `commitCanvasCart`，记录 `atomicCart` 撤销快照（含 `files` 与匹配的 `floorPlan`），失败不改动本地设计。
- [x] `frontend/app/composables/useFloorDrawingUpload.ts` 新增 `isDeletingDrawing`（并入 `busy`）与 `deleteDrawingAndSpaces`：成功后清理识别轮询/任务 sessionStorage、识别结果视图、`pdfPages`、`fileMap`、本地预览 URL，并把原图备份到 `floorFileBackups` 后从 `floorFiles` 删除。
- [x] `frontend/app/components/ProjectBenchOverview.vue` 在 `#result-actions` 内识别按钮正下方新增 `overview-delete-drawing` 与 Teleport 确认弹窗（锁定提示、错误提示、Esc/取消/关闭/遮罩关闭、`overviewModalOpen` 联动、楼层/账号/权限变化重置，异步返回复核楼层/作用域/权限上下文）。说明：提交 `a3721672` 同时把工作区原有的未提交改动（上传按钮背景图、移除「当前楼层图纸」卡片与放大弹层及对应 e2e 断言调整）一并提交，详见下方「交付与下一步」。
- [x] 扩展 `frontend/scripts/e2e-overview-upload.mjs` 模拟回归并同步文档。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-23 | 复用 `canvas/cart-transaction` + `planZoneDeletion`，不新增后端接口、不用 `/reset` | 服务端已有 EDIT 权限、CAS 与选品一致性校验；`/reset` 硬删全部画布行且清空撤销基础 | 前端只需组装目标快照与撤销快照 |
| 2026-12-23 | 提交前先落盘 `persistTimer` 草稿并拉取最新远端画布/购物车计算删除 | 本地缓存可能落后于远端，直接删本地快照会误删或漏删他人改动 | 远端无目标图纸或图纸 ID 不符时直接拒绝 |
| 2026-12-23 | 原图移入 `floorFileBackups` 而非彻底销毁 Blob | `loadFloorFile` 支持备份表回读，画布撤销恢复 `files` 后原图仍可用 | 当前 `floorFiles` 表立即清空，满足删除后无图纸底图 |
| 2026-12-23 | 删除按钮放在 `#result-actions` 插槽内（`FloorDrawingUploadPanel` 外部 `v-if` 已限制 EDIT 权限与非文档手画楼层） | 自然继承只读/审计/文档手画隐藏规则；`hasFloorDrawing` 保证无图隐藏 | 弹窗打开状态并入 `overviewModalOpen` |
| 2026-12-23 | `watch(hasFloorDrawing)` 放在 `const hasFloorDrawing` 声明之后；落盘判断不用 `flushPendingCanvasSave()` | 前者在 setup 同步执行时触发 TDZ 导致组件挂载失败（首轮 `e2e:overview-upload` 已捕获并修复）；后者在无 `persistTimer` 且 `syncState === 'error'` 时直接返回 false 会让失败后重试永远失败 | 落盘改为 `persistTimer` 存在时调 `flushPersistToApi(context)` 并检查 `canvasRevision <= savedCanvasRevision` |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | Windows / Node + pnpm，Nuxt 生产构建（`frontend/.output`） | `cd frontend && pnpm build` | 通过（修复 TDZ 后复跑通过） | 未执行独立 lint/typecheck（项目未配置） |
| 2026-12-23 | Chromium headless，拦截全部 API 的模拟回归（脚本自起 `.output/server/index.mjs`） | `pnpm e2e:overview-upload` | 通过。覆盖：无图隐藏删除按钮与识别图纸按钮、有图显示且删除按钮在识别按钮下方；只读权限隐藏；弹窗打开禁用空间编辑跳转、取消不发事务；锁定空间提示与禁用确认及解锁恢复；409 失败保留空间/图纸/购物车并显示错误；确认删除只发一次事务且 `files: []`、无 zone/空间关联对象与已删空间选品行；store `zones/files/cart` 清空、`floorPlan` 为 null、背景图与识别按钮消失、IndexedDB `floorFiles` 删除；刷新后仍为空态 | 模拟响应，非真实 PostgreSQL 事务 |
| 2026-12-23 | 同上（模拟 API） | `pnpm e2e:overwrite-recognition`、`pnpm e2e:canvas-entry-guard` | 通过 | 未覆盖真实识别服务 |
| 2026-12-23 | 同上（模拟 API） | `pnpm e2e:vision`（2026-12-23 更新识别按钮无图隐藏断言后复跑） | 通过 | 未调用真实百炼/识别服务 |
| 2026-12-23 | 临时本地预览 `PORT=39281 / 39282 node .output/server/index.mjs`，`BASE_URL` 指向该预览 | `pnpm e2e:workflows`（2026-12-23 将未上传图纸断言改为识别按钮隐藏后复跑） | 通过（exit 0） | 拦截 API 模拟 |
| 2026-12-23 | 同上 | `MOCK_API=1 pnpm e2e:smoke` | 未通过（exit 1），停在 `scripts/e2e-smoke.mjs:103` 选择工具提示文案断言（`/点击选择空间.*滚轮/` 与实际「拖动房间可移动…」不符），为 `docs/status.md` 多处记录的既有基线失败，非本次引入 | 该脚本其余后续段未在本次执行中到达 |
| 2026-12-23 | 仓库根目录 | `git diff --check` | 通过（无输出） | 无 |
| 2026-12-23 | 评审复测：Windows / Node 24 / pnpm，重新 `pnpm build`（基于 `6e0b9631` + 评审补充修改） | `cd frontend && pnpm build`、`pnpm e2e:overview-upload`（扩展后）、`pnpm e2e:overwrite-recognition`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:vision`、`pnpm e2e:admin-audit`、本地预览 `BASE_URL` 下 `pnpm e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke`、`node scripts/test-cart-line-reduction.mjs`、`node scripts/test-zone-content-clear.mjs`、`git diff --check` | 构建、上述 5 个定向模拟 e2e、`e2e:workflows`、两个单元脚本与 `git diff --check` 均通过；`e2e:overview-upload` 新增覆盖：关闭按钮与遮罩点击取消、远端图纸被替换拒绝且不发送事务、仅远端锁定空间拒绝且不发送事务、无 `zoneId` 的 `DEL-NOTE` 保留与 `blank: true`、删除后原图写入 `floorFileBackups`、`undo()` 一次事务恢复图纸/空间/选品且跨刷新保持、再次删除刷新保持空态与 `floorPlan: null`；`MOCK_API=1 e2e:smoke` 仍停在 `e2e-smoke.mjs:103` 既有提示文案基线断言 | 均为模拟 API；独立 lint/typecheck 未配置；本地准备期间毫秒级版本竞态未做时序模拟；未执行 Java/CAD、真实后端/PostgreSQL 联调、真实识别与人工业务验收 |
| 2026-12-23 | 未执行 | Java `mvn test`、CAD `dotnet test`、真实后端/PostgreSQL 联调、真实图纸识别、人工业务验收 | 未执行（无 Java/CAD 代码改动，无新接口） | 合并前或交付前仍需真实环境验收 |

## 交付与下一步

变更文件（含 `a3721672` 一并提交的工作区原有背景图改动相关文件）：
- `frontend/app/stores/office.ts`（`clearFloorDrawingAndSpaces`，评审后目标快照 `blank` 改为 `true`）
- `frontend/app/composables/useFloorDrawingUpload.ts`（`isDeletingDrawing`、`deleteDrawingAndSpaces`，评审后补充跨 `await` 上下文复查）
- `frontend/app/components/ProjectBenchOverview.vue`（删除入口与弹窗，以及一并提交的上传背景图、移除 `project-overview-drawing` 卡片/`ImageLightbox`）
- `frontend/scripts/e2e-overview-upload.mjs`（本任务主回归）
- `frontend/scripts/e2e-admin-audit.mjs`、`e2e-vision.mjs`、`e2e-workflows.mjs`、`e2e-canvas-entry-guard.mjs`、`e2e-overwrite-recognition.mjs`（均因上述一并提交的总览卡片移除/背景图改动而调整断言）
- 文档：`docs/tasks/UPLOAD-008-overview-floor-drawing-delete.md`、`docs/README.md`、`docs/status.md`、`docs/product-requirements.md`、`docs/architecture.md`

行为变化与限制：
- 总览「识别图纸」下方新增「删除楼层平面图」入口，二次确认后一次原子事务删除当前楼层图纸与全部空间内容/空间选品，不动项目与楼层参考图、无 `zoneId` 的楼层级公共对象和后端历史识别记录（`blank: true`）。
- 删除写入撤销栈（`atomicCart`），可在画布撤销恢复删除前的空间、选品与图纸记录（依赖同账号同浏览器 IndexedDB `floorFileBackups` 原图备份回读原图底图）。
- 总览布局连带变化（随 `a3721672` 提交的工作区原有改动）：不再显示「当前楼层图纸」卡片及放大预览；只读巡查账号因无上传卡片入口，在总览不再展示图纸预览图；上传按钮在有图片/识别预览时显示图纸背景图。该改动已脱离独立提交基线，如需恢复只读图纸预览需另开任务。
- 锁定空间拒绝由前端本地/远端预检完成，后端 `cart-transaction` 沿用既有 `deleteZones` 权限、CAS 与选品一致性校验，未新增后端 `locked` 专项拦截；本地准备窗口内的版本变化由 `localRevisionAtPrepare` 代码守卫拒绝（该毫秒级竞态未单独做 UI 时序测试）。
- 下一步：在真实后端/PostgreSQL 环境联调验证 `saveCanvasAndCart` 落库与刷新回读、撤销恢复，并进行人工业务验收；确认只读总览不显示图纸预览是否符合产品预期。
