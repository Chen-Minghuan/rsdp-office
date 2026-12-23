# SPACE-003 空间核对页工具栏一键清除空间

状态：已编码待验证
更新日期：2026-12-23
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Space-Clearance` 工作区（基于 `main` `2f788bcb`，已提交 `e93443c8`、`6e0b9631`；评审补充的测试扩展与死样式清理为未提交工作区改动）
关联：[UPLOAD-008](UPLOAD-008-overview-floor-drawing-delete.md)、[UPLOAD-007](UPLOAD-007-overwrite-zones-on-recognition.md)、[PROJECT-008](PROJECT-008-overview-space-batch-actions.md)、[GEOM-021](GEOM-021-space-geometry-content-guard.md)、[产品需求](../product-requirements.md#4-识别结果与无限画布对应)、[架构](../architecture.md)

## 目标与验收

触发：在「空间核对页」（全层视图）顶部工具栏 `SpaceToolbar.vue` 最右侧点击「一键清除空间」（`toolbar-clear-all-spaces`），在二次确认弹窗中点击「确认清除」。

结果：当前楼层所有空间、空间内的内容（家具、泡泡图、建筑/设施/通道标注、`zoneId` 归属便签等）以及空间绑定的购物车选品被清除；楼层平面图底图（`files`）与楼层参考图保留，不删除总览图纸；可通过工具栏「撤销」（Ctrl+Z）一次恢复。

范围：仅前端与模拟回归扩展及文档，不新增后端接口，不修改 Java 或 CAD 服务。

- [x] 位置与显示范围：按钮位于 `SpaceToolbar` 最右侧（`.review-zoom` 末尾、帮助菜单 `CanvasHelpMenu` 之后，带分隔线）；仅在空间核对页（`SpaceReview.vue` 传入 `clearSpaces` 状态）显示；房间排版页（`CanvasToolbar.vue` 的 `mode === 'design'`）不传该 prop，因此不显示。
- [x] 权限与可用态：仅 `canBatchEdit`（非巡查只读、具备项目 EDIT 权限）且当前楼层有空间、画布未处于保存或校准/描摹/测量等阻塞操作时可用；无空间时禁用并附提示。仅显示 `trash` 图标（`aria-label`/`title` 保留「一键清除空间」提示）。
- [x] 二次确认与取消：点击弹出确认弹窗（`clear-all-spaces-dialog`），标题区展示红色垃圾桶图标、当前楼层（`workspace.currentFloorName`）与关闭按钮；正文 14px 主说明 + 13px 底图保留/可撤销提示；下方「待清除空间」标题配数量徽标（`clear-all-spaces-count`）及家具数量列表（单一描边容器 + 分隔线行、限高滚动，锁定空间附琥珀色「已锁定」标签），不再使用嵌套灰框多行 12px 小字；弹窗、图标底、徽标、列表、警示块与按钮均保持全局直角（不设 `border-radius` 覆盖）；锁定提示为琥珀色警示块、失败提示为红色警示块；取消按钮、右上角关闭、遮罩点击与 Esc 均不发送事务并关闭弹窗；打开期间画布快捷键被 `[aria-modal="true"]` 守卫拦截。
- [x] 锁定空间拒绝：存在锁定空间时弹窗显示锁定空间名称提示并禁用「确认清除」，不发送事务；确认提交时 `store.deleteZones` 再次校验锁定空间并拒绝。解锁后恢复可确认。
- [x] 清空原子性与图纸保留：确认后仅提交一次 `PUT .../canvas/cart-transaction`（复用 `office.deleteZones`），删除全部 `zone` 与 `zoneId` 归属对象、清空关联购物车行（共享行按规则扣减/拆分），保留 `files`、楼层参考图与无 `zoneId` 的楼层级对象；`blank: true`、`mode: 'overview'`、`designZoneId: null`。
- [x] 失败与撤销恢复：409/500 等事务失败时弹窗保留并显示错误信息，本地画布对象、购物车、版本号与撤销栈不变，可重试；成功写入一条 `atomicCart` 撤销快照，撤销后恢复全部空间、空间内容与选品（共享行恢复为各房间独立行且总数量不变、选品校验通过）；再次清除后刷新页面保持空态且不重新导入识别空间、底图保留。

## 现状与依赖

- `SpaceToolbar` 由 `SpaceReview.vue` 与 `CanvasToolbar.vue` 共用；本功能通过可选 prop `clearSpaces` + emit `clearSpaces` 驱动，未传入的页面不渲染按钮。
- 复用 `frontend/app/stores/office.ts` 既有 `deleteZones(ids)`：内部使用 `planZoneDeletion`（`cartLineReduction.ts`）计算下一帧对象与购物车及撤销恢复数据，并经 `commitCanvasCart` 一次原子提交，服务端已有 EDIT 权限、`OfficeCanvasCartPolicy`、CAS 校验及 `syncFloorFromCanvas` 解绑与方案失效逻辑。
- 与总览 UPLOAD-008 的「删除楼层平面图并清空空间」区分：本入口只清空空间、空间内容与空间选品，保留 `files` 楼层平面图底图与识别绑定；因此清空后刷新不会触发重新识别导入（与既有批删清空后的行为一致，`e2e:batch-delete` 已覆盖）。

## 实施步骤

- [x] `SpaceToolbar.vue` 增加 `clearSpaces` prop 与 `clearSpaces` 事件，在最右侧渲染红色警示按钮（`trash` 图标，仅显示图标）。
- [x] `frontend/app/assets/css/space-review.css` 新增工具栏 `.review-clear-spaces` 样式与弹窗独立 `.clear-spaces-*` 样式（初版的 `.review-overlap-confirm-danger`/`.review-overlap-error` 在弹窗独立化后已无引用，评审时移除）。
- [x] `SpaceReview.vue` 接入按钮状态与 `confirmClearAllSpaces` 确认弹窗：上下文版本 `reviewContextVersion` 校验防跨楼层/账号误写，成功清理选中态与标签编辑态并提示可撤销，失败保留弹窗显示原因，路由/楼层/账号/权限变化自动关闭重置弹窗；使用 `window.addEventListener('keydown', onClearAllSpacesKeydown, true)` 处理 Esc 关闭与焦点落在取消按钮。
- [x] 扩展 `frontend/scripts/e2e-batch-delete.mjs` 模拟回归并同步文档。
- [x] 增强确认弹窗摘要信息与视觉收口：`SpaceReview.vue` 新增 `clearAllSpacesItems` computed，弹窗使用独立的 `.clear-spaces-*` 类（不再复用 `.review-overlap-dialog` 避免改动重叠提示弹窗），包含图标标题栏（楼层副标题 + 关闭按钮）、14px 影响说明 + 13px 底图/撤销保留说明、标题与数量徽标同行 + 分隔线行式家具数量列表、琥珀/红色提示块及顶部分隔线操作栏（38px 高按钮、红色危险主按钮）；按用户要求不设置任何 `border-radius`（沿用 `main.css` 全局直角），仅阴影加 `!important` 覆盖全局重置；`e2e-batch-delete.mjs` 保留并通过楼层「一层」、数量「2 个空间」及「空间 A · 2 件家具」「空间 B · 1 件家具」断言，并用 Playwright 截图核对桌面、锁定与窄屏状态。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-23 | 直接复用 `store.deleteZones` 而不新增 store 清空方法 | 全部 ID 集合传入即等价于清空全部空间及其内容/选品，已封装锁定守卫、`planZoneDeletion`、`commitCanvasCart` 与撤销快照 | 改动集中在工具栏、核对页弹窗与模拟测试 |
| 2026-12-23 | 通过 `clearSpaces` prop 是否存在控制显隐 | 房间排版页复用同一 `SpaceToolbar`，仅全层核对页传该 prop 即可让排版页自然不显示 | 无需在 `SpaceToolbar` 内判断业务路由或模式 |
| 2026-12-23 | Esc 监听采用 `window` 捕获阶段原生监听 + 打开时聚焦取消按钮 | 首轮 `e2e:batch-delete` 中模板 `@keydown.esc.window` 未触发（画布捕获阶段键盘处理先行）；改用 `window.addEventListener(..., true)` 后稳定通过 | 弹窗打开时 `stopPropagation` 阻止 Esc 触发底层画布取消逻辑 |
| 2026-12-23 | 一键清除测试段放在原批删流程末尾，测试撤销后再清一次用于刷新断言 | `restoreZoneCart` 撤销恢复会将共享选品行拆成各房间独立行（新 `lineId`），提前插入会改变原批删断言依赖的 `CART-SHARED` 行 ID 基线 | 原批删断言基线不变，同时覆盖清空→撤销恢复→再次清空→刷新持久化闭环 |
| 2026-12-23 | 弹窗改用独立 `.clear-spaces-*` 结构与类名，参考 `SpaceEditGuardDialog` 和总览「删除楼层平面图」弹窗的标题/警示块/按钮比例 | 原实现灰框内嵌两排 12px 摘要行 + 12px 列表小卡片 + 12px 长段落，小字与边框层级堆砌；独立类名不影响共用 `.review-overlap-dialog` 的重叠进入弹窗 | 所有 `data-testid` 与断言关键字保持不变，回归脚本无需改动选择器 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | Windows / Node 24 / pnpm，Nuxt 生产构建（`frontend/.output`） | `cd frontend && pnpm build` | 通过（exit 0） | 项目未配置独立 lint/typecheck，未执行 |
| 2026-12-23 | Chromium headless，拦截全部 API 的模拟回归（脚本自起 `.output/server/index.mjs`） | `cd frontend && pnpm e2e:batch-delete` | 通过（exit 0）。覆盖：按钮在最右侧且 READ 权限禁用；取消/Esc 不发事务；锁定空间提示并禁用确认；409/500 失败保留空间/选品/图纸/历史；确认一次原子事务清空对象与购物车、保留 `files`、无空间时按钮禁用；撤销恢复空间与选品且选品校验通过；再次清除后刷新不重新导入空间、底图保留 | 模拟 API 响应，非真实 PostgreSQL 事务 |
| 2026-12-23 | 同上（拦截 API），临时本地预览 `PORT=39293 node .output/server/index.mjs` | `BASE_URL=http://127.0.0.1:39293 pnpm e2e:workflows` | 通过（exit 0，输出 `Workflow E2E passed...`） | 模拟 API |
| 2026-12-23 | 同上，脚本自起预览 | `pnpm e2e:space-marquee` | 未通过（exit 1），停在 `e2e-space-marquee-delete.mjs:256`（`transact(toolbarDelete)` 等待 409 响应 30s 超时）；通过 `git stash` 仅暂存本次 3 个前端文件在干净 HEAD `a3721672` 复跑同一脚本，同样停在第 256 行超时（随后 `git stash pop` 恢复并重新 `pnpm build` 通过），确认为既有基线失败而非本次引入 | 该脚本后续段落未执行到 |
| 2026-12-23 | 未执行 | Java `mvn test`、CAD `dotnet test`、真实后端/PostgreSQL 联调、人工业务验收 | 未执行（无 Java/CAD 代码改动、无新接口） | 交付前仍需真实环境联调与人工验收 |
| 2026-12-23 | Windows，Nuxt 生产构建 + Chromium headless（拦截全部 API，脚本自起 `.output/server/index.mjs`） | `cd frontend && pnpm build`、`cd frontend && pnpm e2e:batch-delete`、根目录 `git diff --check` | 均通过（exit 0）。`pnpm build` 构建完成（含既有重复自动导入警告）；`pnpm e2e:batch-delete` 输出「空间批量删除与一键清除 UI 模拟通过，覆盖版本冲突、选品写入失败、锁定拦截、图纸保留、共享行归属与拆分、选品校验、撤销重做和刷新。」，新增断言确认弹窗楼层「一层」、影响数量「2 个空间」、列表「空间 A / 2 件家具」与「空间 B / 1 件家具」；`git diff --check` 无空白错误（仅有既存 LF→CRLF 提示） | 项目未配置独立 lint/typecheck 未执行；仅模拟 API，未跑 `e2e:workflows` 及真实联调/人工验收 |
| 2026-12-23 | 同上（弹窗视觉重构后重新构建），另用本地预览 `PORT=39295 node .output/server/index.mjs` 跑工作流 | `cd frontend && pnpm build`、`pnpm e2e:batch-delete`、`BASE_URL=http://127.0.0.1:39295 pnpm e2e:workflows`、根目录 `git diff --check`，以及临时 Playwright 脚本截取桌面默认、桌面锁定与 375px 窄屏三种弹窗状态（检查后已删除脚本） | 均通过（exit 0）；截图确认 14px 主说明、38px 按钮、列表分隔线行、锁定琥珀块及移动端排版正常；`git diff --check` 无空白错误 | 模拟 API；独立 lint/typecheck、真实后端/数据库联调与人工业务验收未执行 |
| 2026-12-23 | 用户要求去除全部圆角后，移除 `.clear-spaces-*` 内所有 `border-radius` 声明并重新 `pnpm build` | `cd frontend && pnpm build`、`pnpm e2e:batch-delete`、根目录 `git diff --check`，以及临时 Playwright 脚本检查弹窗内全部元素计算样式并截图（脚本已删除） | 均通过（exit 0）：弹窗及内部所有子元素 `border-radius` 计算值均为 `0px`（non-zero 数量 0），锁定态截图目视确认直角；`git diff --check` 无空白错误 | 模拟 API；独立 lint/typecheck、真实后端/数据库联调与人工业务验收未执行 |
| 2026-12-23 | 评审复测：Windows / Node 24 / pnpm，重新 `pnpm build`（基于 `6e0b9631` + 评审补充修改） | `cd frontend && pnpm build`、`pnpm e2e:batch-delete`（扩展后）、`pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:vision`、`pnpm e2e:admin-audit`、本地预览 `BASE_URL` 下 `pnpm e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke`、`node scripts/test-cart-line-reduction.mjs`、`node scripts/test-zone-content-clear.mjs`、`git diff --check` | 构建、上述 5 个定向模拟 e2e、`e2e:workflows`、两个单元脚本与 `git diff --check` 均通过；`e2e:batch-delete` 新增断言：右上角关闭按钮与遮罩点击取消不发事务、无 `zoneId` 的楼层级便签 `FLOOR-NOTE-1` 在清除及撤销后保留、服务端 `designZoneId: null`；`MOCK_API=1 e2e:smoke` 仍停在 `e2e-smoke.mjs:103` 既有提示文案基线断言 | 模拟 API；单房间 `CanvasToolbar` 不显示按钮由不传 `clearSpaces` prop 保证（未单独在排版页做 UI 导航断言）；共享行独立行恢复沿用前序批删段验证；未执行真实后端/PostgreSQL 联调与人工验收 |

## 交付与下一步

变更文件：
- `frontend/app/components/OfficeCanvas/SpaceToolbar.vue`、`SpaceReview.vue`
- `frontend/app/assets/css/space-review.css`（评审时清理了无引用的 `.review-overlap-confirm-danger`、`.review-overlap-error` 与 `.review-overlap-*:disabled`）
- `frontend/scripts/e2e-batch-delete.mjs`
- 文档：`docs/tasks/SPACE-003-toolbar-clear-all-spaces.md`、`docs/README.md`、`docs/status.md`、`docs/product-requirements.md`、`docs/architecture.md`

行为变化与限制：
- 空间核对页工具栏最右侧新增仅图标的「一键清除空间」按钮，二次确认后复用 `store.deleteZones` 一次原子事务清空全部空间、空间归属对象与空间选品，保留 `files` 底图、参考图及无 `zoneId` 的楼层级公共对象，支持一次撤销恢复。
- 锁定空间拒绝依赖前端弹窗/确认预检与 store 锁定守卫，服务端沿用既有 `deleteZones` 权限与 CAS 校验（未新增后端接口与后端 `locked` 专项校验）。
- 下一步：在真实后端/PostgreSQL 环境验证清空落库、选品解绑与撤销恢复，并进行人工业务验收；`e2e-smoke.mjs:103` 与 `e2e-space-marquee` 的既有基线失败另行处理，不在本任务顺带修复。
