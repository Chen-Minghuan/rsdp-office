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
- 单选：全局离它最近的一个对象（排除自身）。
- 多选：所有选中对象两两之间各输出一条净距（含跨类型）；同类家具对显示“组内”。
- 上限 3：最多同时选 3 个对象查看两两净距；尝试加选第 4 个时拦截并提示改用连线标注。
- 多选：Shift+左键加选/取消家具、设施、建筑标注、布置区、通道，支持同类多选（如门洞净空与窗）与跨类多选；通道的 Ctrl/Cmd+左键仍保留“复制并放置”。编辑卡始终跟随最后点击的对象显示（与 main 单值行为一致）。
- 通道作为普通对象：点选才参与测距（单选通道同样显示离它最近的一个对象）。
- 选中布置区：保留既有边长与墙距标注，另外补充跨类型净距。
- 家具量测数据源使用 `dimensionFurniture`（含布局预览家具与拖动中的位置），预览状态下也能测到家具净距；预览家具也可直接点选纳入测距。
- 连线标注：工具栏「连线」进入，依次点两个对象生成一条常驻净距（`MeasureLinks.vue`，青绿色虚线），随对象移动实时重算，点端点叉号移除，存于空间 `measureLinks`（随撤销/保存走，不影响排版确认）。Esc 退出。
- 新增 `CanvasMeasurements.vue` 世界坐标 SVG 标注层，`pointer-events-none`，文字随视图旋转保持正向；0 mm 使用红色。
- 工具栏“尺寸”右侧新增独立“间距”开关与「连线」工具，与尺寸标注互不影响。
- 画布右下角图例补充“Shift+左键：多选对象，显示两两间距（最多 3 个）”与连线标注的操作提示。
- 修复：手动排版“当前空间或模块尺寸无法用于摆放”改为透出真实门禁原因（`layoutEntryBlocker`）。

## 验收标准

- [x] 未选中对象时不渲染任何新增间距标注。
- [x] 单选对象时显示全局离它最近的一个对象的距离（排除自身）。
- [x] 多选对象显示两两净距，且不重复测量选中对象自身。
- [x] 最多同时选 3 个对象；加选第 4 个被拦截并提示。
- [x] Shift 可加选家具/设施/建筑标注/布置区/通道（含同类多选，如门洞净空与窗），并显示两两净距。
- [x] 布局预览中的家具参与测距，且可直接点选（选中设施/柱子/通道或直接点预览家具均可，e2e 已验证）。
- [x] 连线标注：点两个对象生成常驻净距、随对象移动重算、可移除，撤销/保存走 `objects`。
- [x] 通道点选才参与测距（单选通道同样显示离它最近的一个对象）。
- [x] 隐藏的设施/布置区不参与测量；线型踢脚线不参与。
- [x] 间距为 0（包含或贴合）时仍显示读数并标记为红色。
- [x] “间距”开关独立于“尺寸”，关闭后标注层不渲染。
- [x] 标注层不拦截家具选择、拖动和编辑手柄。
- [x] 手动排版无法摆放时透出真实门禁原因。
- [ ] 真实后端联调与人工视觉验收未执行。

## 实施与验证

- 新增 `frontend/app/utils/objectMeasurements.ts`
- 新增 `frontend/app/components/OfficeCanvas/Measurements.vue`
- 新增 `frontend/app/components/OfficeCanvas/MeasureLinks.vue`
- 修改 `frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- 修改 `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`
- 修改 `frontend/app/components/OfficeCanvas/ProductLayoutEditor.vue`
- 修改 `frontend/app/pages/canvas.vue`
- 修改 `frontend/app/stores/office.ts`（`addMeasureLink` / `removeMeasureLink` / `clearMeasureLinks`）
- 修改 `frontend/app/types/office.ts`（ZoneObject 增加 `measureLinks`）
- 新增 `frontend/scripts/test-object-measurements.mjs` 与 `pnpm test:object-measurements`：覆盖正交/斜向/包含距离、全局最近对象、多选两两距离、跨类型两两距离、连线标注端点缺失隐藏、单选柱子/通道测最近、隐藏设施与布置区、窗线和零距离。
- 新增 `frontend/scripts/e2e-selection-measurements.mjs` 与 `pnpm e2e:selection-measurements`：加载工装示例后，先验证布局预览（未应用）家具可测距且可直接点选，再自动排版；覆盖未选中/单选最近/多选两两/上限 3、设施/建筑标注/布置区跨类型、家具+通道多选、Shift 跨类型多选两两测距、连线标注生成与移除和“间距”开关。使用模拟 API，截图保存在 `output/selection-measurements/`。
- `pnpm build` 通过。
- `pnpm test:object-measurements` 通过。
- `pnpm e2e:selection-measurements` 通过。
- `git diff --check` 通过。

## 当前限制

- 距离按当前可见几何测量；家具拖动、通道拖动进行中不实时跟随，松手写回后再刷新。
- 家具使用占地外包（L 型桌按分段），椅子座席活动区不纳入距离，与既有尺寸标注口径一致。
- 单选只显示全局最近一个对象；多选才显示全部两两距离（上限 3）。标签密集时仍可能与其他尺寸标注重叠。
- 多选期间编辑卡跟随最后点击的对象显示（同类多选时对应最后选中的该类型对象），各类型编辑卡可能同时出现；需要编辑时单击该对象恢复单选。
- 连线标注端点引用对象 ID，端点对象被删除后该连线隐藏（不自动清理 `measureLinks` 记录）。
- 连线标注的颜色与临时标注区分（青绿色虚线），但目前不与「间距」开关联动，始终在排版画布显示。
- 现有 `e2e:layout-regions` 与 `e2e:auto-layout` 在本分支基线读取旧 localStorage 键失败，属上游既有问题，本次未修改；本功能使用独立用例验证。
