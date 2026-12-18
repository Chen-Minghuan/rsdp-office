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
- `pnpm e2e:project-floors`：未通过；脚本在创建侧栏后仍填写已移除的「客户需求」输入框处超时（与本次改动无关的既有脚本陈旧断言），已同步创建后的总览 URL/页面断言，未执行到后续步骤。
- `git diff --check`：通过。
- 未执行真实后端联调与人工浏览器验收；仍断言旧图纸识别页交互的历史脚本未逐项迁移。
