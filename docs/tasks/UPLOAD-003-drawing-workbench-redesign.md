# UPLOAD-003 项目工作台图纸上传与手动画图重设计

## 目标

1. 将工作台的「上传图纸」与「手动画图」调整为楼层下方的平级切换入口，采用左窄右宽两栏布局（左侧 `290px` 操作与进度卡片 + 右侧可滚轮缩放、左键拖动平移的图纸预览区及底部统一「进入空间设计 →」）。
2. 删除质量提示列表、房间明细长列表及底部日志提示。
3. 将进度条升级为按阶段权重的自适应渐近进度条（`上传 → 解析 → 识别 → 就绪`），支持真实里程碑锚点、最近耗时中位数自适应及快图完成平滑补满。
4. 在「手动画图」中提供「从空白页面开始画」与「垫图描摹」双起手方式，并将「垫图描摹」收口进同一套空间设计画布（`SpaceReview` 支持 0 空间先做两点校准与两步引导条）。
5. 识别过程中增加「暂停识别」按钮与二次确认弹窗，支持中止请求与轮询。

## 改动文件

- `frontend/app/components/ProjectDrawingRecognition.vue`
- `frontend/app/components/RecognitionProgress.vue`
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- `frontend/app/composables/useFloorPlanApi.ts`
- `frontend/app/stores/office.ts`
- `frontend/app/utils/spatial/review.ts`
- `frontend/scripts/e2e-recognition-progress.mjs`
- `frontend/scripts/e2e-drawing-entry.mjs`

## 验证记录

- 前端构建：`npm run build` 在 `frontend/` 通过（含暂停中断与确认弹窗改动后）。
- 格式检查：`git diff --check` 无格式错误。
- 模拟 API 浏览器回归：
  - `node scripts/e2e-recognition-progress.mjs`：通过（含缓存命中、刷新续查、失败保留底图、完成停查）。
  - `node scripts/e2e-space-review.mjs`：通过（自适应进度条与空间核对回归）。
  - 专项验证 `verify-trace-flow.mjs`（本地 PNG 预览、`手动画图 → 垫图描摹`、0 空间两点校准、空白画图）与 `verify-abort-flow.mjs`（暂停识别二次确认弹窗与中断停轮询）：通过。
- 未执行 / 阻塞项：
  - `node scripts/e2e-drawing-entry.mjs` 已同步新按钮名称与 Tab 选择器，但停在既有第 126 行 `getByTitle('当前图纸：7.png', { exact: true })`（`SpaceReview.vue` 无该 `title` 属性）。
  - `pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、真实后端联调与部署未执行。
