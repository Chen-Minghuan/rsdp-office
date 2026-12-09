# LAYOUT-052 一次性测距

状态：已实现，待真实画布视觉验收
更新日期：2026-12-08

设计师点击工具栏「测距」，依次点击两个物体。画布显示两个物体占地边沿的最短净距，两个物体沿原有图形边缘显示绿色描边。结果显示后再次点击任意物体或画布空白处，清除读数与高亮并退出测距。Esc 也可提前退出。

支持家具、预览家具、设施（含折线型踢脚线）、建筑标注、布置区、通道和墙体。测距使用毫米坐标，贴合、重叠或包含时为 0 mm。隐藏设施、隐藏布置区不参与。距离只在当前操作中展示，不写入空间对象。

## 2026-12-09 任意两对象测距与墙体吸附（PR #84 评审修复）

评审反馈：踢脚线会占用测距端点却无读数。根因是 `facilityFootprintRing` 对折线设施返回 null，踢脚线不在测距目标清单内，但点击处理不看形状照样登记端点。

测距目标几何从单一「闭合占地环」泛化为「闭合环 + 开口折线」两类：环↔环保留包含判 0，涉及折线的组合统一走线段-线段最短距离（复用 `segmentDistance`）。踢脚线折线直接作为目标，标签显示「踢脚线」；墙体按 `zoneRing` 每条边拆为独立目标（id 为 `空间id#wall-边序号`），点哪面墙测哪面。点击墙边带吸附：距最近墙边 16 屏幕像素内才登记，超出阈值不动作；被测墙边贴合墙线画绿色描边。

验证：`frontend/scripts/test-object-measurements.mjs` 覆盖折线设施入目标、墙边目标、环↔折线、折线↔折线、贴墙为 0 与点到线段距离；新增 `frontend/scripts/e2e-measure-anything.mjs` 专项（模拟 API + 独立预览服务）实测踢脚线↔家具出读数、家具↔墙吸附与墙边绿色描边、踢脚线↔墙，截图见 `output/measure-anything/`；`pnpm build`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过。真实多空间画布人工验收待执行。

实现位于 `frontend/app/components/OfficeCanvas/CanvasBoard.vue`、`MeasureLinks.vue` 和 `frontend/app/utils/objectMeasurements.ts`。`frontend/scripts/test-object-measurements.mjs` 覆盖几何距离、临时两对象读数与端点缺失。旧空间数据可能含有 `measureLinks` 字段，类型保留以便读取旧记录，但界面不显示旧常驻连线。

待验收：真实画布逐类点击与绿色描边视觉效果。
