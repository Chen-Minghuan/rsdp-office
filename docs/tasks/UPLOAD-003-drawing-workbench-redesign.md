# UPLOAD-003 项目工作台图纸上传与手动画图重设计

## 目标

1. 将工作台的「上传图纸」与「手动画图」调整为楼层下方的平级切换入口，采用左窄右宽两栏布局（左侧 `290px` 操作与进度卡片 + 右侧可滚轮缩放、左键拖动平移的图纸预览区及底部统一「进入空间设计 →」）。
2. 删除质量提示列表、房间明细长列表及底部日志提示。
3. 将进度条升级为按阶段权重的自适应渐近进度条（`上传 → 解析 → 识别 → 就绪`），支持真实里程碑锚点、最近耗时中位数自适应及快图完成平滑补满。
4. 在「手动画图」中提供「从空白页面开始画」与「垫图描摹」双起手方式，并将「垫图描摹」收口进同一套空间设计画布（`SpaceReview` 支持 0 空间先做两点校准与两步引导条）。
5. 已提交的后台识别可以停止查看进度，并用同一任务继续查询结果。

## 改动文件

- `frontend/app/components/ProjectDrawingRecognition.vue`
- `frontend/app/components/RecognitionProgress.vue`
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- `frontend/app/composables/useFloorPlanApi.ts`
- `frontend/app/stores/office.ts`
- `frontend/app/utils/spatial/review.ts`
- `frontend/scripts/e2e-recognition-progress.mjs`
- `frontend/scripts/e2e-drawing-entry.mjs`

## PR 原提交验证

- 前端构建：`npm run build` 在 `frontend/` 通过（含暂停中断与确认弹窗改动后）。
- 格式检查：`git diff --check` 无格式错误。
- 模拟 API 浏览器回归：
  - `node scripts/e2e-recognition-progress.mjs`：通过（含缓存命中、刷新续查、失败保留底图、完成停查）。
  - `node scripts/e2e-space-review.mjs`：通过（自适应进度条与空间核对回归）。
  - 专项验证 `verify-trace-flow.mjs`（本地 PNG 预览、`手动画图 → 垫图描摹`、0 空间两点校准、空白画图）与 `verify-abort-flow.mjs`（暂停识别二次确认弹窗与中断停轮询）：通过。
- 未执行 / 阻塞项：
  - `node scripts/e2e-drawing-entry.mjs` 已同步新按钮名称与 Tab 选择器，但停在既有第 126 行 `getByTitle('当前图纸：7.png', { exact: true })`（`SpaceReview.vue` 无该 `title` 属性）。
  - `pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、真实后端联调与部署未执行。

## 2026-12-14 PR #90 合并修复

- 描摹准备后校验账号、楼层、图纸和画布修订。其他楼层或已更换图纸的迟到响应不会落稿。普通入口和旧识别地址均优先打开当前描摹稿，应用识别结果需另行确认。
- 描摹通过图纸记录保存底图引用、原始坐标范围、Y 轴方向和校准比例。保留空间要求图片及其坐标范围一致。换图时需显式清空后重新描摹，校准工具会结束正在进行的画区交互。
- 已识别底图复用按楼层授权的资源。未识别位图使用有体积上限的压缩预览，沿用已有画布文件字段；另一浏览器可以读取已保存底图和校准信息。确认清空时按楼层同步清除该稿的空间、家具和选品关系。保留原空间时也会更新方案令牌，阻止旧会话的同版本保存覆盖描摹稿。
- 停止查看进度只结束当前浏览器的轮询，后台继续识别。保留原任务编号和继续查询入口。保留主分支管理员只读权限、已保存识别预览和房间明细。识别接口沿用会话核对请求机制，账号复核期间阻止提交，过期响应不回填图纸。

### 合并验证

- 前端冻结锁文件安装和生产构建通过。排版几何、CAD 坐标换算及同图轮廓继承测试通过。
- 模拟 API 浏览器回归通过，覆盖流程、冒烟、图纸入口、描摹、识别进度、会话核对、空间核对与复核竞态、管理员巡查、楼层、项目刷新、工作区隔离及自动排版。描摹专项覆盖本地图片加载期间切楼层、CAD 原始坐标保留、校准后画区、另一浏览器恢复和确认后才替换旧稿。
- Java 全量共 766 项，0 失败、0 错误、78 项按环境跳过。另在隔离的 PostgreSQL 中运行楼层保存和管理员巡查权限两项集成测试，均通过。
- 真实 CAD、PDF 与 AI 识别服务的端到端联调和人工业务验收未执行。
