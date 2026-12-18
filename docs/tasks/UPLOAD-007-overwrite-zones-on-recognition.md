# UPLOAD-007 识别图纸覆盖已有空间确认

## 目标

项目总览点击「识别图纸」完成识别后，如果当前楼层画布上已有空间，不再直接自动应用或只提示未应用，而是弹窗确认是否清空当前楼层全部空间及其内容并使用最新识别结果。

## 行为

- 识别完成且 `store.zones` 非空时，在 `ProjectBenchOverview.vue` 显示确认弹窗，提示「当前画布上已有空间，是否全部删除并使用最新识别结果？」。
- **清空**：删除当前楼层全部空间及其中的家具、泡泡图（`layoutRegions`）、设施（`facilities`）、障碍/通道等空间内容，清空当前楼层购物车，并一次性应用最新识别结果与底图；与空间绑定的批注/箭头/参考图随空间删除，楼层级未归属对象保留。通过 `office` store 的 `replaceFloorWithRecognition` 使用画布与选品事务提交，保留撤销快照；保存失败时保持原画布并显示错误。
- **取消**：丢弃本次识别结果（清除识别状态并恢复当前图纸原有识别绑定），不改动画布上的空间、家具、泡泡图、设施或购物车内容，关闭弹窗。
- 存在已锁定空间时拒绝清空并提示先解锁；识别未产出可用空间时不显示覆盖弹窗。

## 涉及文件

- `frontend/app/components/ProjectBenchOverview.vue`
- `frontend/app/composables/useFloorDrawingUpload.ts`
- `frontend/app/stores/office.ts`
- `frontend/scripts/e2e-overview-upload.mjs`
- `frontend/scripts/e2e-vision.mjs`

## 验证记录

- `pnpm build`：通过。
- `pnpm e2e:overview-upload`：通过（新增覆盖弹窗取消不改动画布并丢弃本次结果、清空后删除家具/泡泡图/设施/购物车并应用最新识别结果的断言）。
- `pnpm e2e:vision`：通过（已有空间识别完成后显示覆盖弹窗，取消后继续失败识别流程）。
- `pnpm test:drawing-context`、`pnpm test:cart-line-reduction`、`pnpm test:zone-content-clear`：通过。
- `git diff --check`：通过。
- 未执行真实后端/数据库联调与人工业务验收；所有 UI 回归均为拦截 API 的 Chromium headless 模拟。
