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

- 完整 `e2e:workflows`、真实后端/数据库联调、Java/CAD 测试、独立 lint/typecheck 与人工业务验收。

## PR #141 评审修复

1. **非矩形自由缩放跟手**：`scalePolygonContourFree` 改为按被拖顶点相对固定对侧包围盒边的实际投影计算 `sx/sy`，确保凹顶点（如 L 形 `V2(4000,1000) -> (4000,2000)`）精确跟手；补齐横向、纵向、斜向拖动与零高/零宽拒绝用例。
2. **显式 `rectangleFrame` 与稳定 ID**：`resizeEdgeFromVertex`、`SpatialCanvas.vue`（`editDimension` 事件与 `data-dimension-edge-start/end`）及 `SpaceReview.vue`（`dimensionEditing` / `openDimensionEdit` / `applyDimensionEdit`）改为使用稳定顶点 ID 与边端点 ID；仅在显式存在有效 `rectangleFrame` 且为四点矩形时传播对边，四点多边形模式（`rectangleFrame = null`）只移动选中顶点。
3. **最短边长下限对齐规则**：尺寸输入下限由硬编码 `10 mm` 改为与 `docs/spatial/geometry-rules.md` 一致的 `> 1 mm`（导出 `MIN_VALID_EDGE_LENGTH_MM = 1`），输入框改为 `min="1" step="any"`，单测补充 `1 mm` 拒绝与 `1.5 mm` 放行。
4. **同步 `e2e-space-review.mjs`**：将第 740–755 行旧单点拖动与 `axis-guide` 断言更新为飞书式非矩形自由缩放断言（保持 6 顶点、跟手同向移动、显示缩放提示与原轮廓、不显示旧辅助线、单次保存），并将末尾旋转矩形角点测试的 `Shift` 同步为 `Alt`。
5. **文档同步与 `Alt` 手势锁定**：同步更新 `docs/architecture.md`、`docs/product-requirements.md` 与本任务记录；按 `architecture.md` 既有约定将 `Alt` 在 `pointerdown` 时锁定（拖动中途按/松 `Alt` 不切换手势），并在 `e2e-space-rotate-handle.mjs` 补充中途按 `Alt` 不切换断言。

### 修复后验证

- `node frontend/scripts/test-bubble-contour.mjs`：12 组断言全部通过。
- `corepack pnpm build`（`frontend/`）：通过（18.6s）。
- `BASE_URL=http://localhost:3001 node frontend/scripts/e2e-space-rotate-handle.mjs`（模拟 API）：全部通过。
- `node frontend/scripts/e2e-space-review.mjs`：在既有基线第 227 行颜色断言（`#dcd2f3` ≠ `#f4c2d4`，与 GEOM-023 记录一致）提前停止，未到达后续轮廓编辑段；未修改无关基线断言。
- `git diff --check`：无空白错误。
