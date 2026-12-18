# UPLOAD-004 仅上传未识别时的画布入口与楼层匹配

状态：已实现，待人工业务验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Create-Strategy`（合并基线 `abe138f9`，合并提交 `379b1ec4`）；本轮测试补全与边界修复为未提交工作区改动
关联：[UPLOAD-005](UPLOAD-005-canvas-local-underlay.md)、[UPLOAD-006](UPLOAD-006-project-create-overview-and-retire-drawing-page.md)、[UPLOAD-007](UPLOAD-007-overwrite-zones-on-recognition.md)、[架构](../architecture.md)、[开发规范](../development.md)

## 目标与验收

触发：仅上传图纸、尚未进行空间识别时，整页进入 `/canvas?floorId=<楼层>`。

结果：与已识别状态一样正常显示画布并保留已有空间/方案编辑，而不是停留在「请先识别当前图纸，再进入空间」；地址中的 `floorId` 必须对应实际楼层，不存在的楼层不能借用其他楼层数据显示画布，其他有效楼层只显示自己的数据。

范围：画布入口判定、楼层一致性、本地图纸与旧远端画布的合并保护、识别中入口状态；不新增后端接口。

- [x] 仅上传图片未识别时直接显示画布，保留已有空间与图纸方案，不再显示识别提示页。验证：`pnpm e2e:canvas-entry-guard`。
- [x] 不存在的 `floorId` 跳回项目工作台且不渲染画布；其他有效楼层只显示自己的数据。验证：`pnpm e2e:canvas-entry-guard`。
- [x] 识别进行中（含旧分析标识落后于新任务、远端旧画布覆盖本地缓存时）进入画布只显示识别状态与进度，不渲染旧画布；完成后未确认覆盖保留原画布，已确认覆盖直接应用并清除任务标记。验证：`pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition`。
- [x] 上传与重新识别都会推进本地画布修订并保存任务，刷新不会丢失上传记录或进行中的识别绑定。验证：`pnpm e2e:canvas-entry-guard`、`pnpm e2e:overwrite-recognition`。

## 现状与依赖

1. 上传新图纸只更新了 `files`，未推进本地 `canvasRevision`。整页进入画布时，远端已有的旧画布（修订号不小于本地）会覆盖本地 `files`；随后画布入口又把「有图纸但无匹配识别方案」判为未就绪，显示识别提示页而非画布。
2. `canvas.vue` 原先未校验地址 `floorId` 是否等于当前已加载楼层。无效 `floorId` 在跳转完成前、或楼层切换响应返回前，可能先用首个/上一个楼层的数据渲染画布。
3. 识别任务写入 sessionStorage，但早期 `recognitionTask` 匹配在绑定分析标识不一致时返回 `null`，且重新识别同样只更新 `files` 未推进修订；旧绑定或旧远端画布会让画布提前显示。

## 实施步骤

- [x] `frontend/app/composables/useFloorDrawingUpload.ts`：确认新图纸、发起重新识别及回填任务标识时递增 `canvasRevision` 并保存本地草稿，作为明确的本地画布变更。
- [x] `frontend/app/stores/office.ts`：初始化应用远端画布前，如果本地存在带 `drawingId` 且远端还没有的图纸（上传尚未同步），跳过旧远端画布覆盖，保留本地上传记录与已有设计。
- [x] `frontend/app/utils/drawingContext.ts`：新增 `drawingNotYetRecognized`，区分识别未发起（无 `analysisId`）与已发起识别。
- [x] `frontend/app/pages/canvas.vue`：仅上传未识别时允许直接显示画布并保留已有空间/方案编辑；新增 `entryFloorMismatch` 楼层一致性占位；识别中先查询 `/api/v1/floor-plan/{analysisId}` 每秒轮询，仅渲染 `drawing-entry` 与 `RecognitionProgress`；同一图纸重新识别时任务分析标识覆盖可能落后的旧绑定；应用成功无条件清除任务后再处理 watch 重跑。
- [x] `frontend/scripts/e2e-canvas-entry-guard.mjs` 与 `frontend/package.json`：新增 `e2e:canvas-entry-guard` 回归；合并主线工具栏后同步「新建房间」弹层选择形状。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-18 | 上传与重新识别都递增 `canvasRevision` | 远端旧画布修订号不小于本地时会覆盖尚未同步的新图纸/新任务 | 刷新后保留上传记录与识别状态 |
| 2026-12-18 | 识别任务持久化优先于旧分析绑定 | 同一图纸重新识别、远端旧画布覆盖本地时，任务标识才是当前进行中的识别 | 画布页只显示识别状态，旧画布不抢先渲染 |
| 2026-12-18 | 画布页覆盖应用成功后无条件清除任务 | `replaceFloorWithRecognition` 更新 `appliedAnalysisId` 会触发 watch 重跑，原 `cancelled` 判断提前返回留下任务 | 新任务不残留，避免后续误判 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | `frontend/`，Node v24.20.0 / pnpm 12.11.2 | `pnpm build` | 通过 | 不代表 lint/typecheck |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:canvas-entry-guard` | 通过：仅上传显示画布并保留旧空间/方案、本地上传底图、继续画区、无图片楼层、无效 floorId 跳回、其他楼层隔离 | 真实后端/PostgreSQL、人工验收未执行 |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm test:drawing-context` | 通过：`drawingNotYetRecognized`、`drawingMatchesPlan`、`recognitionRunning`、上传文件校验 | 仅纯函数 |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition` | 通过：识别中进入画布只显示识别状态；旧分析绑定下仍停留识别页并在完成后自动应用 | 均为模拟 API |

## 2026-12-18 识别进行中入口恢复

### 问题

`protectedUnappliedDrawing` 原本用于阻止重新识别结果覆盖已有设计，但当前楼层已有空间/方案时，它会直接放行画布，导致图片识别进行中进入 `/canvas?floorId=…` 仍渲染旧画布，而不是像此前一样显示当前图纸识别状态。

### 改动

- `canvas.vue`：`protectedUnappliedDrawing` 不再跳过识别状态查询；识别进行中保持 `entryLoading` 并每秒继续查询，只渲染 `drawing-entry` 与 `RecognitionProgress`；识别完成后未确认覆盖的受保护图纸恢复显示原画布，已确认覆盖的直接应用新结果并清除任务标记。
- `utils/recognitionTask.ts` 与 `canvas.vue`：识别任务进行中写入 sessionStorage；本地文件缓存缺少 `analysisId` 时，画布入口按当前楼层/图纸匹配任务回填识别标识，并在需要时绑定回 `store.files`。

### 验证

- `pnpm e2e:canvas-entry-guard`、`pnpm e2e:overview-upload` 通过；未执行真实后端/PostgreSQL 联调与人工浏览器验收。

## 交付与下一步

- 变更：`frontend/app/composables/useFloorDrawingUpload.ts`、`frontend/app/pages/canvas.vue`、`frontend/app/utils/recognitionTask.ts`、`frontend/app/stores/office.ts`、`frontend/app/components/OfficeCanvas/SpaceReview.vue`、`frontend/scripts/e2e-canvas-entry-guard.mjs`、`frontend/scripts/e2e-overwrite-recognition.mjs`、`frontend/package.json`、相关文档。
- 下一步：使用真实后端与真实图纸/账号做人工业务验收；本地底图在校准前按图片像素边界显示，校准后按毫米换算，真实样本比例仍需实测。
