# UPLOAD-007 识别图纸覆盖已有空间确认

状态：已实现，待人工业务验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Create-Strategy`（合并基线 `abe138f9`，合并提交 `379b1ec4`）；本轮边界修复与新增回归为未提交工作区改动
关联：[UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)、[UPLOAD-005](UPLOAD-005-canvas-local-underlay.md)、[UPLOAD-006](UPLOAD-006-project-create-overview-and-retire-drawing-page.md)、[架构](../architecture.md)

## 目标与验收

项目总览点击「识别图纸」时，如果当前楼层画布上已有空间，在识别开始前弹窗确认是否清空当前楼层全部空间及其内容并使用最新识别结果；确认后开始识别并在完成后原子应用，取消则不开始识别、不改动画布。识别进行中进入画布页只显示当前图纸识别状态，不渲染旧画布。

- [x] 已有空间时，「识别图纸」及 PDF「确认页码并识别」在调用 `/api/v1/floor-plan/analyze` 前弹窗确认；取消不创建任务、不修改图纸识别绑定、不改动画布、空间、家具、泡泡图、设施或购物车。验证：`pnpm e2e:overview-upload`、`pnpm e2e:vision`。
- [x] 确认后识别成功自动原子应用：删除当前楼层全部空间及其家具、泡泡图、设施、购物车等内容，再应用最新识别结果与底图；与空间绑定的批注/箭头/参考图随空间删除，楼层级未归属对象（如 `note`）保留；保留撤销快照。验证：`pnpm e2e:overwrite-recognition`。
- [x] 识别或保存失败时保持原画布与旧设计，显示错误；识别任务与覆盖意图保留，刷新后自动重试并在成功时应用。验证：`pnpm e2e:overwrite-recognition`。
- [x] 存在已锁定空间时在发起识别前（按钮/入口与 `recognizeFile`/`confirmZoneOverwrite` 守卫）拒绝清空并提示「存在已锁定空间，请先解锁后再清空并识别」，不调用分析接口、不改绑定。验证：`pnpm e2e:overwrite-recognition`。
- [x] 无预先覆盖确认的任务（如其他入口恢复或识别期间新画空间）在完成后发现已有空间时仍弹窗确认；取消清除任务并恢复图纸原有 `analysisId` 与 `analysisPageNumber`，且刷新前后均保留任务与旧绑定。验证：`pnpm e2e:overwrite-recognition`。
- [x] 识别进行中访问 `/canvas?floorId=…`：即使本地缓存或远端画布仍持有旧分析标识/旧画布，也只显示 `drawing-entry` 与 `RecognitionProgress`，不渲染旧画布；识别完成后未确认覆盖保留原设计，已确认覆盖自动应用并清除任务。验证：`pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition`。

## 现状与依赖

- 识别任务存 `sessionStorage`（`frontend/app/utils/recognitionTask.ts`），含图纸标识、分析标识、页码、`overwriteZones` 及本轮的 `previousAnalysisId`/`previousAnalysisPageNumber`。
- 画布与选品使用 `office` store 的 `replaceFloorWithRecognition` 事务提交，保留撤销快照。
- 本地图纸与远端画布合并遵循 [UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)。

## 实施步骤

- [x] `useFloorDrawingUpload.ts`：`requestRecognition`/`recognizeFile`/`confirmZoneOverwrite` 在清空覆盖前拦截已锁定空间；`recognizeFile` 记录旧 `analysisId`/页码、写入任务并推进 `canvasRevision`；`pollRecognition` 完成时覆盖确认与阶段后确认分支保留任务至提交成功；抽取 `commitRecognitionOverwrite`/`finishOverwriteRecognition` 统一清除任务与重置状态；`cancelZoneOverwrite` 恢复旧绑定；提取 `recognizeDisabled` 供面板与总览共用。
- [x] `canvas.vue`：识别任务仅按图纸 ID/名称匹配，不因旧 `analysisId` 不同而失效；`effectiveDrawing` 以任务的分析标识/页码覆盖落后旧绑定；覆盖应用成功在 `cancelled` 判断前清除任务；回填 `analysisId` 时推进 `canvasRevision`；旧提示文案改为指向项目总览。
- [x] `FloorDrawingUploadPanel.vue`、`ProjectBenchOverview.vue`：使用 `upload.recognizeDisabled`；移除总览中重复的禁用逻辑与确认/取消包装，模板与 Esc 直接调用 composable。
- [x] `recognitionTask.ts`：新增 `previousAnalysisId` / `previousAnalysisPageNumber`。
- [x] `frontend/scripts/e2e-overwrite-recognition.mjs` 与 `frontend/package.json`：新增 `e2e:overwrite-recognition` 模拟 API 回归（锁定拒绝、保存失败保留与刷新重试、撤销/层级对象保留、阶段后取消恢复绑定跨刷新、旧分析绑定/远端旧画布下识别中入口与完成后应用）。
- [x] 同步合并主线 PR #110 后的 `e2e-canvas-entry-guard`、`e2e-project-floors`、`e2e-space-structure` 选择器与编号断言。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-18 | 锁定空间在识别前拒绝，不只依赖 UI 禁用 | 配置/多入口下需服务逻辑与 composable 双重守卫 | 提示用户先解锁后重试 |
| 2026-12-18 | 覆盖确认与阶段后确认在提交成功前不清任务 | 提前清除后若保存失败或刷新，覆盖意图丢失，旧设计被误保留或无法恢复取消绑定 | 失败/刷新可自动重试并在确认后完成原子覆盖 |
| 2026-12-18 | 记录旧分析标识与页码 | 阶段后取消需要还原原有识别绑定；原实现只清除绑定或无法反映刷新 | 取消后画布/刷新回到旧绑定，任务清除 |
| 2026-12-18 | 画布入口以任务分析标识覆盖旧绑定 | 远端旧画布覆盖本地缓存时，旧 `analysisId` 会让画布页误判非识别中或匹配失败 | 识别中入口始终只显示识别状态，完成后正确应用 |
| 2026-12-18 | 复用 `recognizeDisabled` 计算属性 | 面板与总览原各写一份禁用条件，易漂移 | 上传/识别按钮禁用规则单点维护 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | `frontend/`，Node v24.20.0 / pnpm 12.11.2 | `pnpm build` | 通过（最终重构后重新构建） | 不代表 lint/typecheck |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:overwrite-recognition`（新增） | 通过：锁定拒绝且不调分析接口；保存失败保留旧设计与任务，刷新自动重试并应用，保留楼层级 `note`、删除家具/购物车/`layoutRegions`/`facilities`，撤销/重做正常；阶段后任务写入 `previousAnalysisId:'OLD-B'`/页码 `3`，刷新保留，取消还原绑定/页码并清任务；远端修订 999 + 旧绑定时画布页仅显示 `drawing-entry`/`recognition-progress`、无 `.space-review`，完成后应用并清任务 | 全部 API 模拟 |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:overview-upload`、`pnpm e2e:vision`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:workflows`（单独重跑） | 通过：识别前弹窗确认/取消、自动应用与清理、识别中入口状态 | 模拟 API；`e2e:workflows` 并行批量运行曾出现无关规格尺寸断言竞态 |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm test:drawing-context`、`pnpm test:cart-line-reduction`、`pnpm test:zone-content-clear` | 通过 | 仅纯函数 |
| 2026-12-18 | 工作区 | `git diff --check` | 通过 | — |

## 交付与下一步

- 变更：`frontend/app/composables/useFloorDrawingUpload.ts`、`frontend/app/components/ProjectBenchOverview.vue`、`frontend/app/components/FloorDrawingUploadPanel.vue`、`frontend/app/pages/canvas.vue`、`frontend/app/utils/recognitionTask.ts`、`frontend/app/components/OfficeCanvas/SpaceReview.vue`、新增 `frontend/scripts/e2e-overwrite-recognition.mjs`、`frontend/package.json` 及相关文档。
- 剩余限制：所有验证均为模拟 API，未执行真实后端/数据库联调、真实识别样本与人工业务验收；未执行独立 lint/typecheck 或统一 CI。
