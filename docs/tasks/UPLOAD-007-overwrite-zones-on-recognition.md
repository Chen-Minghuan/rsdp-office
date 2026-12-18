# UPLOAD-007 识别图纸覆盖已有空间确认

## 目标

项目总览点击「识别图纸」时，如果当前楼层画布上已有空间，在识别开始前弹窗确认是否清空当前楼层全部空间及其内容并使用最新识别结果；确认后开始识别并在完成后原子应用，取消则不开始识别、不改动画布。识别进行中进入画布页只显示当前图纸识别状态，不渲染旧画布。

## 行为

- 已有空间时，`ProjectBenchOverview.vue` 的「识别图纸」及 PDF「确认页码并识别」先调用 `requestRecognition`，在发起 `/api/v1/floor-plan/analyze` 前显示确认弹窗，提示「当前画布上已有空间，是否全部删除并使用最新识别结果？」。
- **清空**：关闭弹窗并开始识别，同时记录本次覆盖意图（写入 sessionStorage 任务，刷新/切层恢复仍保留）。识别成功产出空间后自动通过 `office` store 的 `replaceFloorWithRecognition` 提交一次画布与选品事务：删除当前楼层全部空间及其中家具、泡泡图（`layoutRegions`）、设施（`facilities`）、障碍/通道等空间内容，清空当前楼层购物车，并一次性应用最新识别结果与底图；与空间绑定的批注/箭头/参考图随空间删除，楼层级未归属对象保留。保留撤销快照；保存失败或识别失败时保持原画布并显示错误。存在已锁定空间时拒绝清空并提示先解锁。
- **取消**：识别开始前取消仅关闭弹窗，不创建识别任务、不修改图纸识别绑定，也不改动画布上的空间、家具、泡泡图、设施或购物车内容。
- 若进行中的识别任务没有预先确认覆盖（例如在其他入口恢复的任务），完成后发现已有空间时仍会弹窗确认；此时取消会清除识别状态并恢复图纸原有识别绑定，丢弃本次结果且不改动画布。
- 识别进行中访问 `/canvas?floorId=…` 时，`canvas.vue` 根据当前图纸 `analysisId`（必要时从 sessionStorage 任务回填）查询识别状态并每秒轮询，只显示 `drawing-entry` 与 `RecognitionProgress`，任何情况下都不渲染画布；识别完成后如已有设计且未确认覆盖则保留原设计，已确认覆盖的直接应用最新结果并清除任务标记。

## 涉及文件

- `frontend/app/components/ProjectBenchOverview.vue`
- `frontend/app/components/FloorDrawingUploadPanel.vue`
- `frontend/app/composables/useFloorDrawingUpload.ts`
- `frontend/app/pages/canvas.vue`
- `frontend/app/stores/office.ts`
- `frontend/app/utils/recognitionTask.ts`
- `frontend/scripts/e2e-overview-upload.mjs`
- `frontend/scripts/e2e-vision.mjs`

## 验证记录

- `pnpm build`：通过。
- `pnpm e2e:overview-upload`：通过（已有空间时识别开始前弹窗且不立即创建任务、取消不开始识别且不改动画布、确认后自动应用并删除家具/泡泡图/设施/购物车；识别中整页进入 `/canvas` 显示 `drawing-entry` 与 `recognition-progress` 且无 `.space-review`）。
- `pnpm e2e:vision`：通过（已有空间时识别前确认覆盖，取消不发起识别，确认后识别失败不清空已有空间）。
- `pnpm e2e:canvas-entry-guard`：通过。
- `pnpm e2e:workflows`：通过。
- `pnpm test:drawing-context`、`pnpm test:cart-line-reduction`、`pnpm test:zone-content-clear`：通过。
- `git diff --check`：通过。
- 未执行真实后端/数据库联调与人工业务验收；所有 UI 回归均为拦截 API 的 Chromium headless 模拟。
