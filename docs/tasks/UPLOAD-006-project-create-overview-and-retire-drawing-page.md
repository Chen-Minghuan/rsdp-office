# UPLOAD-006 创建项目进入总览并下线旧图纸识别页

## 目标

1. 创建项目成功后进入当前创建楼层的项目总览：`/workspace/project-bench?view=overview&floorId=<楼层ID>`。
2. 删除旧 `/workspace/project-bench?floorId=<楼层ID>`（以及 `view=drawing`）下显示的图纸识别页面内容。
3. 删除前核对旧页面方法是否仍被其他页面或组件调用；仍有调用的保留，无调用的清理。

## 实现

- `frontend/app/stores/workspace.ts`：`activateFloor` 的打开参数改为总览语义，`createProject` 激活首个楼层后跳转 `projectOverviewRoute(floorId)`；创建侧栏与创建弹窗共用该流程。
- `frontend/app/pages/workspace/project-bench.vue`：移除 `ProjectDrawingRecognition` 页面分支与旧返回栏；新增旧地址重定向中间件，带 `floorId` 的旧地址替换跳转到同楼层 `view=overview`，仅 `view=drawing` 时回到项目列表。
- `frontend/app/components/ProjectDrawingRecognition.vue`：删除。
- `frontend/app/composables/useWorkspaceNavigation.ts`、`frontend/app/pages/index.vue`、`frontend/app/pages/home.vue`、`frontend/app/components/OfficeCanvas/SpaceReview.vue`、`frontend/app/pages/canvas.vue`、`frontend/app/components/ProjectFloorTree.vue`、`frontend/app/components/ProjectBenchOverview.vue`：移除 `isProjectDrawing` 和旧页面入口，统一指向项目总览或项目列表。
- 清理旧页面独占且已无调用的方法：`projectDrawingRoute`、`useFloorDrawingUpload` 的 `canOpenCurrentDrawing` / `canApplyRecognition` / `clearForBlankCanvas`、`office` store 的 `startHandDrawing` / `startUnderlayTracing`。总览、画布与自动应用仍复用的上传/识别/描摹逻辑保留。
- 同步更新路由与工作台说明文档。

## 验证

执行环境：`frontend/`，模拟 API，Chromium headless。

- `pnpm build`：通过。
- `pnpm e2e:project-create-overview`（新增）：通过。创建含 `1F / 2F` 的项目后 URL 为 `/workspace/project-bench?view=overview&floorId=OFLR-NEW-1` 并显示首个楼层总览；访问旧 `?floorId=OFLR-NEW-1` 与 `?view=drawing&floorId=OFLR-NEW-2` 均替换重定向到同楼层总览；无楼层的 `?view=drawing` 回到项目列表；不再渲染旧图纸识别页。
- `pnpm e2e:overview-upload`：通过（同时修正方案列非断行空格旧断言，末尾改为检查旧地址重定向总览）。
- `pnpm e2e:project-floors`：未通过；脚本在创建侧栏后仍填写已移除的「客户需求」输入框处超时。该输入由本分支前序提交 `79dff65d` 移除，属本分支变更引起的脚本断言更新，非基线既有问题；已同步创建后的总览 URL/页面断言，当轮未执行到后续步骤。
- `git diff --check`：通过。
- 未执行真实后端联调与人工浏览器验收；仍断言旧图纸识别页交互的历史脚本未逐项迁移。

## 2026-12-18 测试补全与脚本退役

- 退役仅针对已删除旧图纸识别页的脚本并从 `package.json` 移除入口：`e2e:drawing-entry`（旧上传页/手动画图/进入空间）、`e2e:drawing-trace`（旧描摹入口与多文件拖放）、`e2e:recognition-progress`（旧页停止查看/续查/进入空间设计）、`e2e:upload-hmr`（旧 `index.vue` 上传热更新）。新行为由 `e2e:overview-upload`、`e2e:workflows`、`e2e:vision`、`e2e:canvas-entry-guard`、`e2e:project-create-overview` 及新增 `test:drawing-context` 等覆盖；渐进识别详情中的旧页展示（阶段文案、停止查看）不再有 UI 入口，未迁移。
- `e2e:vision` 改写为项目总览上传校验：单图选择、批量拖放拒绝、格式校验、换图/刷新、IndexedDB 持久化、PDF 指定页码、识别自动应用及失败反馈。
- 同步修复受本分支影响的既有脚本：`e2e:workflows`、`e2e:smoke`、`e2e:workspace-isolation`、`e2e:project-refresh`、`e2e:admin-audit`、`e2e:space-structure`、`e2e:space-review-race`、`e2e:project-floors`、`e2e:floor-references`（新增空状态布局断言）。
- 新增 `test:drawing-context` 纯函数用例，覆盖 `drawingNotYetRecognized`、`drawingMatchesPlan`、`recognitionRunning` 及上传文件类型/标识校验。
- 本地模拟 UI 回归通过：`pnpm build`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:project-floors`、`e2e:overview-upload`、`e2e:canvas-entry-guard`、`e2e:project-create-overview`、`e2e:project-permissions`、`e2e:project-teams`、`e2e:requirements-entry`、`e2e:workspace-isolation`、`e2e:project-refresh`、`e2e:admin-audit`、`e2e:space-structure`、`e2e:space-review-race`、`e2e:floor-references`、`e2e:vision`、`e2e:topbar-nav`、`e2e:batch-delete`、`e2e:project-status`、`e2e:sidebar-collapse`、`e2e:review-measure`、`e2e:scheme-render-entries`、`test:drawing-context`。
- 既有失败/未修复：`e2e:space-review` 停在基线同样的「去校准」旧按钮断言；`e2e:product-scheme` 停在 `LSTPL-` 模板 ID 不变断言；`e2e:module-recommendations` 等待不存在的 `#canvas-selection-help`；这些均有基线失败记录或相关文件非本分支改动，未计为通过。`e2e:floor-references` 已验证空状态布局。真实后端、真实图纸/AI、人工验收、Java/CAD 测试与独立 lint/typecheck 未执行。
