# LAYOUT-052 选中对象间距标注

状态：已编码待验证
更新日期：2026-12-07
负责人：Claude
关联：LAYOUT-012、GEOM-016、GEOM-018、LAYOUT-040

## 背景与目标

排版画布已有空间外接尺寸、家具行/组净距和布置区边长/墙距标注，但家具、设施、建筑标注、布置区、通道之间没有统一的跨类型距离读数。用户核对排版时需要在画布上直接看到“选中对象离最近的其他对象有多远”，用于判断通道净宽、柱子留距和布置区边界是否合理。

交互定为“选中对象时显示”：不选中不增加任何新标注，选中后只显示与最近对象的边到边净距，避免全量标注铺满画布。

## 实施范围

- 新增 `objectMeasurements` 纯函数模块：
  - 家具使用 `furnitureFootprintRects`（含 L 型桌分段与旋转外包）；
  - 设施使用占地环（线型踢脚线没有占地，不参与）；
  - 建筑标注使用多边形轮廓，窗的 1mm 标注带按窗线测量；
  - 布置区使用 `layoutRegionRing`；
  - 通道使用当前可见条带（含两侧净距与凹形空间裁剪分段）。
- 距离为环到环的最小边距；两轴投影重叠时自然得到正交线，否则取最近点连线；包含/重叠按 0 mm 处理，标注点放在被包住对象中心，不画穿模线。
- 单选：家具、设施、建筑标注、布置区、通道各取最近一个（同类排除自身）。
- 多选家具：额外显示组内最近一对的“组内”净距，并仍显示组外同类最近件。
- 选中通道：家具按左/右（横向通道为上/下）两侧各取最近一件，其余类型各取一个。
- 选中布置区：保留既有边长与墙距标注，另外补充跨类型净距。
- 新增 `CanvasMeasurements.vue` 世界坐标 SVG 标注层，`pointer-events-none`，文字随视图旋转保持正向；0 mm 使用红色。
- 工具栏“尺寸”右侧新增独立“间距”开关，默认开启，与尺寸标注互不影响。

## 验收标准

- [x] 未选中对象时不渲染任何新增间距标注。
- [x] 单选家具时显示家具/设施/建筑标注/布置区/通道五类最近距离（存在对应对象时）。
- [x] 多选家具显示组内最近一对，且不重复测量选中对象自身。
- [x] 选中通道时，家具按左右（或上下）两侧分别取最近件。
- [x] 隐藏的设施/布置区不参与测量；线型踢脚线不参与。
- [x] 间距为 0（包含或贴合）时仍显示读数并标记为红色。
- [x] “间距”开关独立于“尺寸”，关闭后标注层不渲染。
- [x] 标注层不拦截家具选择、拖动和编辑手柄。
- [ ] 真实后端联调与人工视觉验收未执行。

## 实施与验证

- 新增 `frontend/app/utils/objectMeasurements.ts`
- 新增 `frontend/app/components/OfficeCanvas/Measurements.vue`
- 修改 `frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- 修改 `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`
- 修改 `frontend/app/pages/canvas.vue`
- 新增 `frontend/scripts/test-object-measurements.mjs` 与 `pnpm test:object-measurements`：覆盖正交/斜向/包含距离、五类最近对象、多选组内、通道左右两侧、隐藏设施与布置区、窗线和零距离。
- 新增 `frontend/scripts/e2e-selection-measurements.mjs` 与 `pnpm e2e:selection-measurements`：加载工装示例并自动排版后，验证未选中/单选/多选、通道两侧、设施/建筑标注/布置区跨类型、五类同时显示和“间距”开关。使用模拟 API，截图保存在 `output/selection-measurements/`。
- `pnpm build` 通过。
- `pnpm test:object-measurements` 通过。
- `pnpm e2e:selection-measurements` 通过。
- `git diff --check` 通过。

## 当前限制

- 距离按当前可见几何测量；家具拖动、通道拖动进行中不实时跟随，松手写回后再刷新。
- 家具使用占地外包（L 型桌按分段），椅子座席活动区不纳入距离，与既有尺寸标注口径一致。
- 标注只显示每类最近一个对象，不做全量网格或阈值过滤；标签密集时仍可能与其他尺寸标注重叠。
- 现有 `e2e:layout-regions` 与 `e2e:auto-layout` 在本分支基线读取旧 localStorage 键失败，属上游既有问题，本次未修改；本功能使用独立用例验证。
