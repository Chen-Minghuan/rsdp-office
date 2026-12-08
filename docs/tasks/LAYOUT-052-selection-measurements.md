# LAYOUT-052 一次性测距

状态：已实现，待真实画布视觉验收
更新日期：2026-12-08

设计师点击工具栏「测距」，依次点击两个物体。画布显示两个物体占地边沿的最短净距，两个物体沿原有图形边缘显示绿色描边。结果显示后再次点击任意物体或画布空白处，清除读数与高亮并退出测距。Esc 也可提前退出。

支持家具、预览家具、设施、建筑标注、布置区和通道。测距使用毫米坐标，贴合、重叠或包含时为 0 mm。隐藏设施、隐藏布置区以及无占地面积的踢脚线不参与。距离只在当前操作中展示，不写入空间对象。

实现位于 `frontend/app/components/OfficeCanvas/CanvasBoard.vue`、`MeasureLinks.vue` 和 `frontend/app/utils/objectMeasurements.ts`。`frontend/scripts/test-object-measurements.mjs` 覆盖几何距离、临时两对象读数与端点缺失。旧空间数据可能含有 `measureLinks` 字段，类型保留以便读取旧记录，但界面不显示旧常驻连线。

待验收：真实画布逐类点击与绿色描边视觉效果。
