# UPLOAD-006 创建项目进入总览并下线旧图纸识别页

状态：已实现，待人工业务验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Create-Strategy`（合并基线 `abe138f9`，合并提交 `379b1ec4`）；本轮测试补全为未提交工作区改动
关联：[UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)、[UPLOAD-005](UPLOAD-005-canvas-local-underlay.md)、[UPLOAD-007](UPLOAD-007-overwrite-zones-on-recognition.md)、[WORKSPACE-003](WORKSPACE-003-project-floors.md)

## 目标与验收

创建项目成功后进入当前创建楼层的项目总览：`/workspace/project-bench?view=overview&floorId=<楼层ID>`；删除旧 `/workspace/project-bench?floorId=<楼层ID>`（以及 `view=drawing`）下显示的图纸识别页面内容；删除前核对旧页面方法是否仍被其他页面或组件调用，仍有调用的保留、无调用的清理。

- [x] 创建含楼层项目后进入首层项目总览 URL 并显示首层总览；创建侧栏与创建弹窗共用同一流程。验证：`pnpm e2e:project-create-overview`。
- [x] 旧 `?floorId=…` 与 `?view=drawing&floorId=…` 地址替换跳转到同楼层 `view=overview`；仅 `?view=drawing` 回到项目列表；不再渲染旧图纸识别页。验证：`pnpm e2e:overview-upload`、`pnpm e2e:project-create-overview`。
- [x] 删除旧图纸识别页组件及无调用方法；仍被总览、画布复用的上传/识别/描摹逻辑保留。验证：`pnpm build`、`pnpm e2e:workflows`、`pnpm e2e:vision`。
- [x] 仅针对已删除旧页面的 e2e 脚本退役并从 `package.json` 移除入口，相关用户路径由新回归覆盖。验证：见下方验证记录。

## 现状与依赖

- 项目总览成为楼层 uploading/识别/查看入口；画布入口遵循 [UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)。
- 历史脚本删除前已检索确认仅覆盖旧图纸识别页；旧渐进识别详情页文案（阶段文案、停止查看）不再有 UI 入口。

## 实施步骤

- [x] `frontend/app/stores/workspace.ts`：`activateFloor` 的打开参数改为总览语义，`createProject` 激活首个楼层后跳转 `projectOverviewRoute(floorId)`；创建侧栏与创建弹窗共用该流程。
- [x] `frontend/app/pages/workspace/project-bench.vue`：移除 `ProjectDrawingRecognition` 页面分支与旧返回栏；新增旧地址重定向中间件，带 `floorId` 的旧地址替换跳转到同楼层 `view=overview`，仅 `view=drawing` 时回到项目列表。
- [x] `frontend/app/components/ProjectDrawingRecognition.vue`：删除。
- [x] 清理 `isProjectDrawing` 和旧页面入口：`useWorkspaceNavigation.ts`、`index.vue`、`home.vue`、`SpaceReview.vue`、`canvas.vue`、`ProjectFloorTree.vue`、`ProjectBenchOverview.vue`、`AppSidebar.vue`，统一指向项目总览或项目列表。
- [x] 清理旧页面独占且已无调用的方法：`projectDrawingRoute`、`useFloorDrawingUpload` 的 `canOpenCurrentDrawing` / `canApplyRecognition` / `clearForBlankCanvas`、`office` store 的 `startHandDrawing` / `startUnderlayTracing`。总览、画布与自动应用仍复用的上传/识别/描摹逻辑保留。
- [x] 退役旧页专用脚本 `e2e:drawing-entry`、`e2e:drawing-trace`、`e2e:recognition-progress`、`e2e:upload-hmr`；`e2e:vision` 改写为项目总览上传校验；新增 `test:drawing-context`。
- [x] 同步更新受影响的既有脚本并更新路由与工作台说明文档。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-18 | 旧图纸识别页整体退役，旧地址重定向总览 | 总览已承载逐层上传/识别/页选择与楼层参考图 | 旧脚本中仅覆盖该页的入口从 `package.json` 移除 |
| 2026-12-18 | 合入主线 PR #110 后同步选择器 | 「新建房间」改为形状弹层（`sketch-shape-rect`/`sketch-shape-poly`），需求编号改为 `1. ` | 修复 `e2e:canvas-entry-guard`、`e2e:project-floors`、`e2e:space-structure` 旧断言 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | `frontend/`，Node v24.20.0 / pnpm 12.11.2 | `pnpm build` | 通过（最新构建含最终重构） | 不代表 lint/typecheck |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:project-create-overview` | 通过：创建 `1F / 2F` 项目后进入首层总览；旧 `floorId` 与 `view=drawing` 重定向；不再渲染旧页 | 真实后端/数据库、人工验收未执行 |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:project-floors` | 通过（修正已退役的 `drawing-workbench-floor` 断言为 `project-bench-overview`，需求编号正则改为 `1. `） | 模拟 API |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:workflows`、`pnpm e2e:vision`、`pnpm e2e:workspace-isolation`、`pnpm e2e:project-refresh`、`pnpm e2e:space-review-race`、`pnpm e2e:floor-references`、`pnpm e2e:project-status`、`pnpm e2e:sidebar-collapse`、`pnpm test:drawing-context` | 通过 | 均为模拟 API；`e2e:workflows` 并行批量运行曾出现规格尺寸断言竞态，单独重跑通过，后续仍需留意并行稳定性 |
| 2026-12-18 | 模拟 API，Chromium headless | 上一轮记录的 `MOCK_API=1 pnpm e2e:smoke`、`e2e:project-permissions`、`e2e:project-teams`、`e2e:requirements-entry`、`e2e:admin-audit`、`e2e:topbar-nav`、`e2e:batch-delete`、`e2e:review-measure`、`e2e:scheme-render-entries`、`e2e:space-structure` | 通过（见 2026-12-18 测试补全记录；本轮最终构建重跑了 `e2e:space-structure`、`e2e:sidebar-collapse` 等，其余沿用上一轮记录） | 未逐项在本轮最终构建重跑 |

**2026-12-18 测试补全与脚本退役（历史记录）**

- 退役仅覆盖已删除旧图纸识别页的脚本；新行为由 `e2e:overview-upload`、`e2e:workflows`、`e2e:vision`、`e2e:canvas-entry-guard`、`e2e:project-create-overview` 及 `test:drawing-context` 覆盖；渐进识别详情中的旧页展示未迁移。
- 既有失败未计为通过：`e2e:space-review` 停在基线同样的「去校准」旧按钮断言；`e2e:product-scheme` 停在 `LSTPL-` 模板 ID 不变断言；`e2e:module-recommendations` 等待不存在的 `#canvas-selection-help`。
- 未执行真实后端、真实图纸/AI、人工验收、Java/CAD 测试、独立 lint/typecheck 与统一 CI。

## 交付与下一步

- 变更：旧页删除与入口清理（见实施步骤）、`frontend/package.json`、受影响 e2e 脚本、本文档及相关路由说明。
- 下一步：真实后端与人工业务验收；按产品需要决定是否迁移既有失败项脚本。
