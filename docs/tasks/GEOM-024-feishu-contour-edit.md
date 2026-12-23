# GEOM-024 飞书式编辑轮廓、边框双箭头光标与点击角点改边长

## 目标

- 编辑轮廓模式下角点默认拖动为飞书式自由缩放（移除原自由拖单角点模式；`＋` 新插入转折点的即拖保留），`Alt + 拖动` 为等比缩放。
- 鼠标悬停边框时显示对应方向的双箭头缩放光标，悬停角点显示斜向双箭头，悬停 `＋` 添加转折点保持十字光标不变。
- 点击角点后高亮相邻两条边的尺寸标签，点击标签可输入精确边长数值（mm）按尺寸调整空间。
- 角点悬停提示补全「单击：点击相邻边长修改尺寸」说明。

## 改动

- `frontend/app/utils/spatial/contourTransform.ts`：新增 `scaleRectangleContourFree`（固定对角、保持直角与旋转角、宽深独立缩放）、`scalePolygonContourFree`（固定对侧包围盒边自由缩放）与 `resizeEdgeFromVertex`（从指定角点按边长调整相邻边；矩形平移对边保持直角与旋转角，非矩形仅移动选中角点）。
- `frontend/app/components/OfficeCanvas/SpatialCanvas.vue`：
  - 新增 `edgeCursor(space, index)` 按边框法线方向设置 `ew-resize` / `ns-resize` / `nwse-resize` / `nesw-resize`；角点始终显示斜向双箭头；`＋` 补点保持 `crosshair`。
  - 角点 `pointerdown` 等比修饰键由 `Shift` 改为 `Alt`；角点悬停提示与 `aria-label` 更新为三行说明（拖动缩放空间 / Alt + 拖动等比缩放 / 单击点击相邻边长修改尺寸）。
  - 选中角点时高亮其两条相邻边的尺寸标签并新增 `editDimension` 事件，点击标签不触发画布拖动、指针捕获或空白取消。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：
  - 新增 `altPressed` 与 `dimensionEditing` 状态；角点默认走自由缩放、`Alt` + 拖动走等比缩放，实时显示原轮廓虚线与尺寸气泡，非法终点放弃提交。
  - 接入 `dimension-edit-popover` 浮层输入 mm 数值（校验 `>= 10` mm），回车或确定经 `resizeEdgeFromVertex` 与现有几何守卫落库，保留选中角点并支持撤销。
  - 编辑栏提示文案更新为飞书式交互说明。
- 测试：`frontend/scripts/test-bubble-contour.mjs` 新增自由缩放与按角点改边长用例（共 12 组）；`frontend/scripts/e2e-space-rotate-handle.mjs` 更新为 `Alt` 并新增自由拖角缩放、边框双箭头/十字/角点光标、点击角点输入边长并撤销及三行提示文案断言；`frontend/scripts/e2e-space-review.mjs` 同步更新 `Alt` 与新文案。

## 验证

基于 `yrt/feishu-contour-edit`（`origin/main` 之上）实际执行：

- `node frontend/scripts/test-bubble-contour.mjs`：12 组断言全部通过。
- `corepack pnpm build`（`frontend/`）：通过。
- `e2e-space-rotate-handle.mjs`（`BASE_URL=http://localhost:3001`，模拟 API）：全部通过。
- `git diff --check`：无空白错误。

## 未执行

完整 `e2e:workflows` / `e2e:space-review`、真实后端/数据库联调、Java/CAD 测试、独立 lint/typecheck 与人工业务验收。
