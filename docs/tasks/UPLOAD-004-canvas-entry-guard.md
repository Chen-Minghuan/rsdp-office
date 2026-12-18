# UPLOAD-004 仅上传未识别时的画布入口与楼层匹配

## 目标

仅上传图纸、尚未进行空间识别时，进入 `/canvas?floorId=<楼层>` 应与已识别状态一样正常显示画布，并保留已有空间与图纸编辑，而不是停留在「请先识别当前图纸，再进入空间」。地址中的 `floorId` 必须对应实际楼层：不存在的楼层不能借用其他楼层数据显示画布，其他有效楼层只显示自己的数据。

## 原因

1. 上传新图纸只更新 `files`，未推进本地 `canvasRevision`。整页进入画布时，远端已有的旧画布（修订号不小于本地）会覆盖本地 `files`；随后画布入口又把「有图纸但无匹配识别方案」判为未就绪，显示识别提示页而非画布。
2. `canvas.vue` 原先未校验地址 `floorId` 是否等于当前已加载楼层。无效 `floorId` 在跳转完成前、或楼层切换响应返回前，可能先用首个/上一个楼层的数据渲染画布。

## 改动

- `frontend/app/composables/useFloorDrawingUpload.ts`：确认新图纸时递增 `canvasRevision`，作为明确的本地画布变更。
- `frontend/app/stores/office.ts`：初始化应用远端画布前，如果本地存在带 `drawingId` 且远端还没有的图纸（上传尚未同步），跳过旧远端画布覆盖，保留本地上传记录与已有设计。
- `frontend/app/utils/drawingContext.ts`：新增 `drawingNotYetRecognized`，识别未发起（无 `analysisId`）与已发起识别的入口处理区分开。
- `frontend/app/pages/canvas.vue`：仅上传未识别时允许直接显示画布并保留已有空间/方案编辑；仍保留进行中/失败识别的进度与错误提示。新增 `entryFloorMismatch`，地址 `floorId` 与当前加载楼层不一致时只显示加载占位；不存在的 `floorId` 由既有路由逻辑跳回项目工作台。
- `frontend/scripts/e2e-canvas-entry-guard.mjs` 与 `frontend/package.json`：新增 `e2e:canvas-entry-guard` 回归。

## 验证

执行环境：`frontend/`，模拟 API，Chromium headless。

- `pnpm build`：通过。
- `pnpm e2e:canvas-entry-guard`：通过。先建立「旧会议室」及旧方案，再上传 `1.png` 不识别；整页访问 `/canvas?floorId=OFLR-EB1403C1` 显示画布（`.space-review`），保留 `1.png` 上传记录、「旧会议室」空间与 `OLD-ANALYSIS` 方案，不再显示识别提示页。`/canvas?floorId=ARBITRARY-ID` 跳回 `/workspace/project-bench` 且不显示画布；`/canvas?floorId=OFLR-OTHER-0001` 正常显示空白画布且不携带上传楼层图纸与空间。
- `git diff --check`：通过。
- 当前分支既有 UI 回归脚本与最新界面文案/结构不一致，仍失败于本次未改动的旧断言或选择器：`e2e:drawing-entry`、`e2e:space-review-race` 等待旧按钮「画新空间」；`e2e:overview-upload` 方案列非断行空格断言；`e2e:project-floors`、`e2e:admin-audit` 等待旧需求面板文案/标签。未修改这些无关脚本。上述陈旧断言随后在本分支 UPLOAD-006 与测试补全中同步修正（其中 `e2e:project-floors` 侧栏客户需求输入由本分支前序提交 `79dff65d` 移除，`e2e:overview-upload` 方案列断言随总览列渲染改动更新）。
- 未执行真实后端/PostgreSQL 联调与人工浏览器验收；未识别上传图片的底图显示见 [UPLOAD-005](UPLOAD-005-canvas-local-underlay.md)。

## 2026-12-18 识别进行中入口恢复

### 问题

`protectedUnappliedDrawing` 原本用于阻止重新识别结果覆盖已有设计，但当前楼层已有空间/方案时，它会直接放行画布，导致图片识别进行中进入 `/canvas?floorId=…` 仍渲染旧画布，而不是像此前一样显示当前图纸识别状态。

### 改动

- `frontend/app/pages/canvas.vue`：`protectedUnappliedDrawing` 不再跳过识别状态查询。当前图纸存在已发起但未应用的 `analysisId` 时，先查询 `/api/v1/floor-plan/{analysisId}`；识别进行中（`status` 为 `pending`/`analyzing` 或 `processing.stage` 未完成）保持 `entryLoading` 并每秒继续查询，只渲染 `drawing-entry` 与 `RecognitionProgress`，不显示 `.space-review`。识别完成后，未确认覆盖的受保护图纸恢复显示原画布；已确认覆盖清空的任务直接调用 `replaceFloorWithRecognition` 应用新结果。
- `frontend/app/utils/recognitionTask.ts` 与 `canvas.vue`：识别任务进行中写入 sessionStorage；本地文件缓存缺少 `analysisId` 时，画布入口按当前楼层/图纸匹配任务回填识别标识，并在需要时绑定回 `store.files`，避免整页刷新竞态让画布提前显示本地底图或旧画布。

### 验证

- `pnpm build`：通过。
- `pnpm e2e:canvas-entry-guard`：通过。
- `pnpm e2e:overview-upload`：通过。PDF 识别进行中整页进入 `/canvas?floorId=OFFICE-PROJECT-001` 显示 `drawing-entry` 与 `recognition-progress`、显示当前图纸 `overview.pdf`，且 `.space-review` 数量为 0、已有空间不变；返回总览后恢复任务并完成覆盖应用。
- 未执行真实后端/PostgreSQL 联调与人工浏览器验收。
