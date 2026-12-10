# UI-001 空间设计操作提示就近锚定

状态：已编码待验证
更新日期：2026-12-10
负责人：hxy（AI 会话）
基线/交付版本：工作区（分支 hxy/nearby-notify，从 dev/hxy 切出并跟踪 dev/hxy；dev/hxy 已同步 upstream/main `20d42212`）
关联：产品需求「空间核对 / 单空间设计」交互；不涉及几何、接口或业务状态契约

## 目标与验收

触发：用户在空间设计 `/canvas` 页执行任何有结果的操作（确认复核、合并/剔除、旋转、放置家具、应用/确认排版、编辑建筑约束/布置区/设施等）。
结果：操作结果提示（成功/失败/引导性提醒）出现在**触发操作附近**——按钮旁或画布点击处，分级配色、自动消失、可手动关闭，替代原先分散在多处、多数不消失的常驻内联文案。
范围：仅 `/canvas` 页及其组件树的提示展示层与触发方式；**所有提示文案一字不改**，不碰校验逻辑、不碰 `stores/office.ts` 返回约定。

- [x] 新增全局 `useNotify`（composable，auto-import）+ `NotifyHost`（app.vue 挂载，Teleport to body，z-[96]）+ `notifyPosition` 纯函数定位
- [x] 锚点支持：PointerEvent/MouseEvent（画布点击）、HTMLElement（按钮）、{x,y} 坐标、`'top-center'` / `'review-bottom'` 兜底
- [x] 分级时长：success 2500 / info 3000 / warning 4000 / error 6000 ms；悬停暂停计时；全部带 × 关闭
- [x] 队列：最多 2 条，同 scopeId 替换旧提示
- [x] SpaceReview 的 `notify()` 改为薄封装，~30 个调用点逐个补 anchor/type；`className: 'review-toast'` 透传保持 e2e 选择器兼容
- [x] SpatialCanvas 的 pointerDown/pointerUp emit 增加可选 `nativeEvent` 参数，供画布内操作取视口坐标（向后兼容）
- [x] CanvasBoard 新增 `report()`，操作结果（moveProblem/constraintMessage/regionMessage/facilityMessage/placementMessage/referenceFeedback/删除反馈）非空时发就近 toast
- [x] DesignLayoutSidebar / MixedAutoLayoutPanel 的 `applicationMessage` 迁到就近 toast（锚定「应用当前方案」按钮），原内联渲染删除，参数变化时 `dismissScope` 清空
- [x] 画布工具使用说明引导条保留原位，加红色 ×「不再显示这条操作提示」，localStorage（key `canvas-guidance-dismissed`）按文案持久化，点 × 后永久不再显示
- [x] 手动浏览器验证（自建预览 + Playwright 针对性脚本）与 MOCK smoke 回归；space-review 专项为基线既有失败（见验证记录）

## 现状与依赖

- 保留原位不动：`entryError` 整页门禁、SpaceReview 每行复核状态/提示行、DesignLayoutSidebar 预警面板（`layoutPanelWarnings`）、`confirm-problem` 琥珀色实时阻塞提示、`plan.problem` / `activeProposal.problem` 等校验原因行、表单内联 `role="alert"` 错误。
- 保留不动（文案已紧贴按钮，本期不迁）：`ProductLayoutEditor` 的 `message`、`DesignWorkflowSidebar` 的 `actionMessage`/`stepMessage`。
- 不在本期范围：proposal.vue 的 toast、products/users 页内联提示。`useNotify` 的 scopeId/anchor 设计允许后续接入。
- 不重构 `CanvasBoard` 里 `startsWith` 类前缀判断的旧约定（已随 hintText 剥离结果分支而不再承担该职责）。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-10 | 用户反馈提示「位置不明显、分散注意力」，明确要求「提示在点击操作附近」 | 原提示散在 4 处载体、多数常驻不消失 | 确定就近锚定 + 自动消失方案 |
| 2026-12-10 | 引导类提示保留原位，加红色 × 永久关闭 | 用户：「可以添加红色叉叉删除提醒，但是每一次都提醒，不要提醒就删掉」 | 新增 localStorage 按文案持久化关闭 |
| 2026-12-10 | 不开 worktree，主 checkout 切新分支 | 用户明确嫌 worktree 耗内存；切分支前已经用户确认 | 主目录 hxy/nearby-notify 分支 |
| 2026-12-10 | **基线差异**：此前调研基于旧 worktree（hxy/layout-orientation-clearance）分支，其中 `canvas.vue` 的 `scheme-feedback`/`sizeMessage`、`CanvasBoard` 的 `operationFeedback`/`rotate-commit-problem` 在 **origin/main 基线上并不存在** | 切分支后 grep 全前端无这些标识 | 第 3 步缩小为仅 CanvasBoard 的 `hintText`（左下角混合提示条）改造；e2e-multi-furniture.mjs 无 `rotate-commit-problem` 依赖，无需改脚本 |
| 2026-12-10 | **按用户指定流程纠正基线**：原任务分支误从 `origin/main` 创建；先用 stash 单独备份本任务文件，再将 `dev/hxy` 快进至 `upstream/main` 的 `20d42212`，重建同名任务分支并跟踪 `dev/hxy` | 分支 reflog 与三方预检确认旧基线为 2026-11-19，5 个文件需人工合并 | 保留新版主干结构与一键复核汇总文案，只迁回就近提示；新版 `canvas.vue` 顶部引导条接入永久关闭，未把已移除的旧模板/功能带回 |
| 2026-12-10 | `main.css` 全局 `border-radius/box-shadow: 0 !important` 会打死 toast 圆角阴影 | 旧 `.review-toast` 的圆角阴影实际一直未生效 | NotifyHost 样式中圆角/阴影加 `!important` |
| 2026-12-10 | toast 固定定位、创建时计算一次、不跟踪锚点元素 | 存活 ≤6s，避免引入 ResizeObserver 复杂度 | 极端情况（存活期间滚动）轻微错位可接受 |
| 2026-12-10 | `DesignLayoutSidebar.vue` 为 CRLF 行尾，Edit 多行匹配失败 | 文件实际行尾 CRLF | 该行删除用 node 脚本按 CRLF 匹配完成 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | 工作区 hxy/nearby-notify | `git diff --check` | 通过，无空白错误 | — |
| 2026-12-10 | 工作区 | `pnpm build` | 通过（Build complete，exit 0） | — |
| 2026-12-10 | 独立生产预览 127.0.0.1:3210（本分支构建） | `MOCK_API=1 pnpm e2e:smoke`（BASE_URL 指向自建预览） | **通过**：上传→总览→复核→设计→排版确认→方案全链路；截图 02-overview/03-design 目检正常，引导条带红色 × | 3001 被另一 worktree dev server 占用，改用自建预览 |
| 2026-12-10 | 同上 | `pnpm e2e:space-review` | **基线既有失败**（画布未出现，30s 超时）：stash 全部改动后在干净 origin/main 上构建重跑，同样失败，与本次改动无关 | 既有问题，未修 |
| 2026-12-10 | 同上 | 针对性 Playwright 验证脚本（临时，已删） | **通过**：①一键复核 toast 锚定按钮上方居中（实测 x 随真实宽度重算，arrowOffset 指向按钮）；②引导条 × 点击后消失且写入 localStorage；③刷新后被关闭文案不再出现（另一条工具引导正常显示）；④应用排版 toast 紧贴「应用当前方案」按钮，文案「已应用当前预览：25 件，保留 0 件」；截图目检通过 | 队列上限、悬停暂停、dialog 层级未逐项手动验证 |
| 2026-12-10 | **纠正后的最新基线** `20d42212` | `pnpm build`；`mvn -f backend/pom.xml compile`；`git diff --check` | 全部通过；前端仅有主干已有重复导入、chunk、css sourcemap 与 Node 版本提示 | 后端本次仅编译，未重跑全量 Java 测试 |
| 2026-12-10 | 最新基线独立生产预览 127.0.0.1:3210，本机 Edge | `MOCK_API=1 pnpm e2e:smoke`；`pnpm e2e:workflows`；针对性 Playwright 脚本（临时，已删） | **全部通过**：完整工作流通过；一键复核 toast 在按钮上方，应用排版 toast 就近；引导 × 写入 localStorage、立即消失且刷新后不再出现；无页面运行错误 | 内置 Chromium 未下载，改用已安装 Edge；未逐项验证队列、悬停暂停与 dialog 层级 |

### 修复的实现缺陷（验证中发现并修正）

1. **确认按钮 await 后卸载导致锚点失效**：`confirmReview`/`confirmAllReviews` 改为点击时先取按钮矩形，再 await——否则确认成功后按钮随 pendingCount 归零卸载，toast 退回兜底位置。
2. **toast 按最大预留宽度定位导致视觉偏左**：`notifyPlacement` 增加 `measuredWidth` 参数，挂载后实测真实宽度重算 left，箭头跟随锚点。
3. **引导条 × 被画布 pointerdown 拦截**：按钮加 `@pointerdown.stop`（项目里画布浮层按钮的既有先例），Playwright 真实点击才能触发。

### 手动验证清单（部分已由脚本覆盖）

- [x] SpaceReview 一键复核 → toast 就近按钮、自动消失、className `review-toast` 保留
- [x] 引导条红色 × → 消失 + localStorage 持久化 + 刷新后不再出现（按文案粒度）
- [x] DesignLayoutSidebar 应用排版 → toast 紧贴按钮，文案不变
- [ ] 旋转失败/合并剔除的画布点击锚点（SpatialCanvas nativeEvent 链路）——逻辑已就位，未单独脚本验证
- [ ] 队列上限（最多 2 条）、悬停暂停、dialog/lightbox 层级——未逐项验证

## 交付与下一步

变更文件：
- 新增 `frontend/app/composables/useNotify.ts`、`frontend/app/components/NotifyHost.vue`、`frontend/app/utils/notifyPosition.ts`
- `frontend/app/app.vue`（挂 NotifyHost）
- `frontend/app/components/OfficeCanvas/SpatialCanvas.vue`（emit 加可选 nativeEvent）
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`（notify 封装 + 全调用点 anchor/type + 模板 ref/事件透传）
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`（report + 新版 operationStatus 仅保留工具引导）
- `frontend/app/pages/canvas.vue`（新版顶部引导条加红色 ×，按文案永久关闭）
- `frontend/app/components/OfficeCanvas/DesignLayoutSidebar.vue`、`MixedAutoLayoutPanel.vue`（applicationMessage 迁就近 toast）
- `frontend/app/assets/css/space-review.css`（旧 review-toast 样式移除）

行为变化：操作结果提示从「分散的常驻内联文案」改为「就近、分级、自动消失的锚定 toast」；工具引导条可永久关闭。文案零改动。

剩余限制：toast 不跟踪锚点元素（存活期内滚动会轻微错位）；ProductLayoutEditor/DesignWorkflowSidebar 与 proposal/products/users 页提示未接入统一入口，后续可复用 useNotify 迁移。
