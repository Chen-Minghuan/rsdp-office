# LAYOUT-053 家具识别接入实际空间比例

状态：已编码待验证（单元/模拟 UI 验证通过；真实模型与样本业务验收待执行）
更新日期：2026-12-11
负责人：Claude Code
基线/交付版本：`05d5dcd7`；本轮验证与修复为工作区
关联：[LAYOUT-043](LAYOUT-043-reference-and-mixed-layout.md)、[LAYOUT-051](LAYOUT-051-reference-panel-sidebar.md)、[LAYOUT-054](LAYOUT-054-reference-orientation-evidence.md)、[LAYOUT-055](LAYOUT-055-direct-reference-recognition.md)、[架构参考原图](../architecture.md)、[视觉配置](../vision-configuration.md)

> 2026-12-11 后续提示词约束：模型选定一条图例记录后，有有效尺度时必须按该记录固定 `widthMm/depthMm`、方向和 crop 生成同中心归一化 bbox；同一 `templateId` 多规格只能选一条，不得按绘制大小、遮挡或截断缩放。缺少尺度时无法保证固定毫米尺寸。2026-12-12 评审修复在后端将缺失或无效尺度的识别结果统一降为 `low`，返回的归一化 bbox 继续透传。真实模型遵守情况待固定样本验收。

## 目标与验收

触发：用户在已校准的毫米空间点击组合布局参数区的紫色「参考原图摆位」，前端直接裁出房间底图并调用 recognize；不再打开独立面板或另点「识别原图家具」。

结果：后端把裁图像素宽高、裁图实际毫米范围、房间宽深与净面积注入家具识别提示词；Qwen 先按比例估算每件家具的实际占地宽深，再与图例参考尺寸比较以选择 `templateId`，并只输出 `featureDirection/longAxis` 方向证据，由后端确定性映射 `rotation`。返回结构保持归一化 `bbox` + 图例/方向/分组/置信度不变。

范围：只影响 `layout-reference/recognize` 的提示词上下文与请求解析；不改响应字段、不改数据库、不改 `mmPerSourceUnit` 校准契约、不绑定商品 SKU。

- [x] 请求可选携带 `spaceContext`；缺失或非法时降级为仅按形状识别，接口仍返回 200。
- [x] 比例只由裁图实际毫米范围与模型实际收到的像素帧计算，不使用房间宽深反推；裁图与图像宽高比不一致超过 3% 时整体降级。
- [x] 提示词包含实际尺度、房间量级、尺寸估算方法和朝向说明；无比例时明确禁止推断毫米。
- [x] 前端从任务内部 `editing.crop` 与 `zoneMeasurements` 生成上下文并透传；识别估计来源不变，全部结果先进入参考草稿，low 逐项确认及显式应用规则见 LAYOUT-055。
- [ ] 固定真实图纸/空间样本上的图例选择与方向准确率验收（需 `DASHSCOPE_API_KEY`）。

## 接口契约

`POST /api/v1/office/floors/{floorId}/layout-reference/recognize` 新增可选 multipart 字段 `spaceContext`（JSON 字符串）：

```json
{
  "cropWidthMm": 16240.0,
  "cropDepthMm": 10240.0,
  "roomWidthMm": 16000.0,
  "roomDepthMm": 10000.0,
  "roomAreaM2": 160.0
}
```

- 整串为 JSON 对象且长度不超过 1024。
- `cropWidthMm`/`cropDepthMm` 必填，有限数字，范围 100..100000。
- 房间三项可选但必须同时存在且合法：宽深 100..100000，面积 `0 < v <= 10000`。
- 图像像素宽高不由客户端传入；后端从 `VisionImagePreparer` 处理后的裁图读取，确保与真正发给模型的像素帧一致。
- 任一解析/校验失败视为未提供，不返回 400；仅有裁图两项时保留比例、省略房间描述。

## 实施步骤

- [x] `QwenVisionClient` 增加 `SpaceContext`、`SpatialScale` 与 `{{SPATIAL_CONTEXT}}`，保留原有重载。
- [x] 按 `裁图毫米 / PreparedImage 像素` 计算横纵 mm/px；有限性、范围、3% 宽高比一致性和房间面积量级校验失败时降级。
- [x] 提示词资源增加实际尺度段、估算公式、朝向说明与无比例回退文本；图例尺寸仍只用于选型，不作为输出毫米/SKU 依据。
- [x] 控制器解析并校验 `spaceContext`，非法输入整体丢弃。
- [x] 前端类型、`referenceSpaceContext` 纯函数、组合布局按钮/Store/API 透传；不写入任务快照或已确认几何。
- [x] Java 客户端与控制器测试、前端纯函数测试、e2e mock 请求断言。
- [x] 更新任务、README、LAYOUT-043、视觉配置、架构与进度表。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-09 | 比例按裁图毫米尺寸而非房间宽深计算 | 裁图比房间轮廓每边多 120 mm，贴底图边缘时还会被裁切；`editing.crop.w/h` 与上传 PNG 一一对应 | 房间宽深/面积只作提示量级，不参与比例 |
| 2026-12-09 | 返回契约不增加毫米字段 | 前端已用 `bbox × crop` 换算几何；模型估算只用于选型/定向，避免未经验证的第二套尺寸 | 不破坏既有应用、证据和测试契约 |
| 2026-12-09 | 非法上下文整体降级而非返回 400 | 与 `hints` 的“整体回落”一致，兼容旧调用和 e2e mock | 识别始终可用，只损失比例提示 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-09 | 工作区 / Java 21 / 模拟模型 | `mvn -f backend/pom.xml -Dtest=QwenVisionClientTest,OfficeLayoutReferenceControllerTest test` | 39 项通过（客户端 35、控制器 4） | 真实 Qwen 调用 |
| 2026-12-09 | 工作区 / Java 21 | `mvn -f backend/pom.xml test` | 724 项，0 失败、0 错误、67 跳过 | 真实模型与数据库业务验收 |
| 2026-12-09 | 工作区 / Node / 纯函数 | `pnpm test:layout-reference-task` | 通过，覆盖完整/仅裁图/部分房间字段/空 crop/0/NaN | 浏览器裁图生成 |
| 2026-12-09 | 工作区 / Node / 纯函数 | `pnpm test:mixed-layout` | 通过，参考布局共享工具无回归 | 新比例行为 |
| 2026-12-09 | 工作区 / Nuxt | `pnpm build` | 通过 | 运行时行为 |
| 2026-12-09 | 工作区 / 模拟 API | `MOCK_API=1 pnpm e2e:smoke` | 通过 | 真实后端与模型 |
| 2026-12-09 | 工作区 / 模拟 API | `pnpm e2e:workflows` | 通过 | 参考识别专项 |
| 2026-12-09 | 工作区 / 模拟 API | `pnpm e2e:preview-drag` | 失败：等待既有「家具吸附」按钮超时，未进入参考识别；新增 `spaceContext` 断言未执行 | 参考面板完整流程、真实模型 |
| 2026-12-09 | 工作区 / 文档 | `git diff --check` | 通过（仅提示提示词文件 LF→CRLF） | 无 |

## 交付与下一步

变更：家具识别请求新增可选实际尺度上下文；后端按裁图像素计算 mm/px 并注入提示词；前端从当前裁图和空间量测生成数据；相关单元/控制器测试与文档。

剩余限制：Qwen 是否按提示词稳定改善图例与方向，需要固定真实样本验收；`e2e:preview-drag` 的入口问题已在 LAYOUT-054 修复并完整通过，历史失败保留在上方验证记录。真实模型精度、业务验收与部署未执行。
