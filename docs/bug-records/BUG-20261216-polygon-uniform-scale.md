# BUG-20261216 非矩形空间 Ctrl/Cmd 无法等比缩放

日期：2026-12-16
模块：空间轮廓编辑 / 画布交互
状态：已修复，纯函数与模拟 UI 验证通过；真实图纸业务验收未执行

## 问题现象

用户在“编辑轮廓”中选中多边形空间（如西式简餐厅的凹形轮廓）按住 Ctrl + 左键拖真实顶点，顶部提示“仅矩形角点支持 Ctrl / ⌘ 等比缩放”，轮廓不发生等比缩放。

## 根因

`SpaceReview.vue` 的 `selectVertex` 在 `uniformScale` 分支先检查 `rectangleFrame`，非矩形直接清空拖拽并返回提示。原始实现只支持四顶点矩形，没有对任意多边形做中心固定等比缩放的能力，与 Ctrl 键或左键事件本身无关。

## 修复

- `frontend/app/utils/spatial/contourTransform.ts` 新增 `scalePolygonContourUniform`：以轮廓包围盒中心为固定点，按指针到中心的当前/原始距离比统一缩放全部顶点，保留顶点数量、凹口和顶点顺序；零缩放、翻转（点积 ≤ 0）或非法指针/索引返回 `null`。
- `SpaceReview.vue` 在 `selectVertex` 移除矩形门禁；`pointerMove` 按 `rectangleFrame && 四顶点` 分派 `scaleRectangleContourUniform`（固定对角）或 `scalePolygonContourUniform`（中心固定）。普通拖顶点仍是单点移动与横纵吸附。
- `pointerUp` 新增非法终点分支：`uniformScale` 手势若最后落在零缩放/翻转/非法终点，放弃本次提交，不保存最后一个有效预览；正常路径仍只调用一次 `updateZonePolygon`。
- `SpatialCanvas.vue` 将原生 `<title>` 角点提示改为靠近顶点的即时两行 tooltip（悬停显示、开始拖动隐藏），Ctrl/Cmd 下所有多边形顶点高亮并显示按包围盒中心判断方向的 resize 光标；比例提示支持任意多边形（百分比 + 包围盒宽 × 深 mm）。

## 验证

- `test:bubble-contour` 扩展至 11 组并通过：新增六点凹多边形等比缩放、顶点数量、面积按比例平方、零缩放/翻转/非法索引；矩形等比缩放与正交判定回归保留。
- `pnpm --dir frontend build` 通过，保留既有警告。
- `pnpm --dir frontend e2e:space-review` 通过：新增六点凹形 Ctrl 缩放中心固定/同比例/面积平方/一次保存、即时两行 tooltip、非矩形顶点高亮与 resize 光标、非法终点不提交；矩形、普通顶点、补点、拖边、空白退出与既有流程回归保留。
- 非法终点用例先在旧实现上复现“保存最后一个有效预览”失败，再按 TDD 补生产分支后转绿。

## 边界

本次没有修改 Java/CAD、数据库或 API。模拟 UI 与纯函数不替代真实图纸、数据库及人工业务验收；独立 lint/typecheck 与统一 CI 未配置、未执行。
