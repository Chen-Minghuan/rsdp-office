# 图片与 PDF 识别模型配置

更新日期：2026-12-30。项目总览在识别 CAD 截图、PNG/JPG 或 PDF 前可选择 Qwen4-Max、Gemini 4 Neon、GPT-6.2 Sol 或 GPT-6.2 Astra。Qwen4-Max 直连阿里云百炼，Gemini 和 GPT 使用现有 OpenAI 兼容中转站。同一识别任务固定模型。真实识别准确率仍需按 [样本规则](spatial/recognition-validation.md) 验证。

## 1. 网关配置

在项目根目录的私有 `.env`、后端启动环境，或本机 `~/.config/rsdp-office/render-openai.properties` 配置：

```dotenv
DASHSCOPE_API_KEY=你的百炼密钥
# DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
RSDP_RENDER_OPENAI_API_KEY=你的OpenAI兼容网关密钥
# RSDP_RENDER_OPENAI_BASE_URL=https://ai2.tokenspace.net.cn
```

| 变量 | 用途 |
| --- | --- |
| `DASHSCOPE_API_KEY` | Qwen4-Max 使用的百炼密钥，与已有百炼功能共用 |
| `DASHSCOPE_BASE_URL` | 百炼 OpenAI 兼容 HTTPS 地址，默认 `https://dashscope.aliyuncs.com/compatible-mode/v1`。密钥与地域对应 |
| `RSDP_RENDER_OPENAI_API_KEY` | Gemini 4 Neon、GPT-6.2 Sol、GPT-6.2 Astra 与 Nano Banana 生图、默认 Hydrogen 定位共用的网关密钥 |
| `RSDP_RENDER_OPENAI_BASE_URL` | 共用的 HTTPS 网关地址，默认 `https://ai2.tokenspace.net.cn`，可包含末尾 `/v1` |
| `RSDP_VISION_REFINE_ROOM_CONTOURS` | 默认 `true`。并行独立房名定位及保守墙线核查。设为 `false` 时保留主请求初始轮廓，labels-only 仍尝试墙网补救 |
| `RSDP_VISION_API_KEY` / `RSDP_VISION_BASE_URL` | 可选的 Gemini/GPT 图纸识别专用连接。地址和密钥请成对填写，两项都为空时使用共用中转站。 |
| `RSDP_VISION_DRAWING_MODEL` | 图纸默认识别模型。省略时优先兼容已选的旧图纸模型 ID，其他环境默认优先 Astra。 |
| `RSDP_VISION_MODEL` | 百炼通用识图模型，默认 `qwen3-vl-max`。 |
| `RSDP_VISION_LABEL_GROUNDING_GRACE_MS` | 主请求完成后等待独立房名定位结果的最大宽限毫秒数，默认 `15000`；超时取消定位并使用主请求文字定位并写入警告 |
| `RSDP_VISION_URL` | 兼容已有独立 multipart 识别服务。非空时用该服务，图纸选择列表为空 |

后端由 `rsdp.open-ai-gateway` 统一解析中转站连接。只设密钥时使用上表默认地址。缺少密钥时，Gemini/GPT 图纸模型不列入可选项。百炼继续读取自己的变量。

两条线路均采用 OpenAI 兼容的 `POST /v1/chat/completions` 和 Bearer 鉴权。Qwen4-Max 使用非思考模式获取结构化结果。图纸 Qwen 固定使用 `qwen4-max`，已有审核及商品理解仍从 `RSDP_VISION_MODEL` 读取模型名。百炼的模型能力见 [Qwen4-Max 官方文档](https://help.aliyun.com/zh/model-studio/qwen4-max)。

墙线核查直接使用 Java 栅格结构线规则。

## 2. 启动和部署

本地 Java 从仓库根目录或 `backend/` 启动时读取 `.env`。IDEA 使用其他工作目录时可用私有属性文件或启动环境变量。Docker Compose 将两套网关变量传入后端容器。更新配置后重启后端，前端通过模型接口读取配置结果。

模型列表只显示已配置对应网关的选项。默认模型不可用时回退到列表中第一个可用模型。调用失败后用户可选择其他模型重试。密钥保存在后端私有配置。

## 3. 页面使用

上传 PNG/JPG 或 PDF 后，选择「识别模型」并点击「识别图纸」。PDF 文件行可填写要识别的页码，默认第 1 页。模型按次选择，空间、独立房名定位、尺寸证据及房名用途分类使用同一个模型。启动已配置模型的识别后可继续轮询，切换下拉框仅影响下次任务。原始 DWG/DXF 使用 CAD 解析入口。

历史图纸和原识别记录可继续读取。为已有图纸重读尺寸时，已知的模型 ID 走当前对应网关，早期模型 ID 使用当前默认模型。新识别记录 `recognitionGateway`，后台尺寸补充和手动重读均单独记录 `dimensionRecognitionGateway`。
后端检查页码范围，渲染该页，发送标准 PNG 给模型；同一 PNG 保存为识别预览，避免底图与轮廓使用不同缩放。
不跨页拼接，也不会把 PDF 当作普通 image_url 直接提交。

上传页先创建后台任务并显示“处理图片”，标准底图保存后立即可预览，空间识别继续进行；空间识别与房名框定位并行，随后校正轮廓。尺寸证据单独请求，空间草稿可以先查看，结果返回后再补写到同一版底图。显示实际阶段、各步骤耗时和总用时，不显示推测百分比。刷新或导航返回继续查询同一任务，查询暂时失败可点“继续查询识别进度”；模型失败保留已生成底图。完成后沿用项目总览的应用和覆盖确认流程。

相同文件内容、页码、最长边、PDF DPI 和转换版本复用标准图缓存（进程内 30 分钟，8 项/64 MiB，LRU；并发同键只转换一次）。文件名不参与缓存键；模型识别与设计结果不缓存，重新识别仍会调用模型。重启清空缓存，未完成任务明确中断并保留底图，需要重新发起；当前后台队列仅支持单 Java 实例。外部识别服务沿用同步入口，CAD 可独立创建后台解析任务。

标准底图最长边默认不超过 3072px，PDF 默认目标 144DPI（超长边时降低渲染比例）。
当前内置识别支持 PNG/JPEG 和 PDF；加密/损坏 PDF、不支持的图片、无效页码会明确报错。
本地输入文件上限 50MB，编码后仍检查图纸识别的图像大小限制。

未配置密钥或调用失败时，页面显示实际错误；已移除默认房间的演示回退。
旧记录中的 `MOCK_RECOGNITION` 是历史演示结果，应重新识别，不自动转为真实证据。

## 4. 结果与精度边界

主请求输出房名、用途、初始候选 `polygon`、房名文字紧框 `labelBbox`（均归一化 0..1000）及明确印刷的尺寸/面积文字。文字框只定位文字，不能代替空间边界。保留 labels-only 响应兼容；最终轮廓统一转为标准底图像素坐标。
原始模型输出、文件/标准图哈希、供应商请求 ID、页码、质量提示保留在识别原始结果中。
非法/自交/重复候选有提示，未命名有效空间保留。

整图识别默认并行独立房名定位。模型初始候选接受保守墙线核查：在同一标准底图上使用 Java 栅格结构线规则，有限闭合门洞并追踪连通轮廓；核查失败保留初始候选、降为 low 并提示复核。8.png 实测表明 labels-only 无法保证空间完整性，因此不再作为主请求目标。开放功能边界仍是估计，不能宣称精确识别。新批次按同项目、同标准图哈希和唯一房名继承人工轮廓作为设计覆盖层，不改写原始识别。见 [RECOG-014](tasks/RECOG-014-space-completeness-recovery.md)。

RECOG-014 对主请求两种真实错误编码作严格标准化：连续闭合的 `[x1,y1,x2,y2]` 边链或单层压平顶点序列可转换，断链/非数/越界仍拒绝；原始主响应完整保留。排除明确的家具设备条目。具有主请求文字紧框的候选，若墙网与其范围明显不符且无可靠印刷面积支撑，则保留初始轮廓、提示复核，避免茶室吞并楼梯核心。两个真实响应回放均保留 22 命名候选，但候选数量不代表精度验收。

RECOG-013 修复语义接口切换后的丢失：主请求有效文字框可补独立定位缺失，保留 `independentLabelLocalization` 原始响应和逐文字 `source`；主请求补位生成的轮廓保持 low / `contourGrounded=false`。同名数量不一致时做一一部分匹配，未定位对象单独待补画；独立检测多出的房名在设计候选中保留。逐房名轮廓还与可靠的图上印刷面积相对比例交叉检查，明显偏小的隔间碎片尝试墙线合并，证据不足则保留待补画；面积文字不直接形成实际毫米比例。新语义流程另扫描保守封闭墙网区域，未归属部分作为 low 的 `unnamedRegions`，不猜房名，不重复覆盖已有轮廓；过小、狭长、越界泄漏及无效边界不应用。墙线来源记录为 `contourRefinement.wallMaskSource=STRUCTURAL_PIXEL_MASK`，首阶段为 `STRUCTURAL_WALL_MASK`，不再生成分割服务可用性字段或缺少模型提示。详见[修复记录](tasks/RECOG-013-recognition-pipeline-recovery.md)。

墙线 V5 支持由结构网络连接的细双线隔墙，并改进同名房间一一匹配；未经墙线证实的候选（包括未尝试校正的分区）统一降置信并逐空间提示。7.png 冻结实图恢复 9 个封闭区域，开放分区及其他未闭合区域仍未验收，不能认为任意新图均准确。无需增加配置或数据库表，详见 [RECOG-008](tasks/RECOG-008-thin-partitions-and-repeated-labels.md)。

原始识别仍保留 `units=px`、`coordinateSystem=SOURCE_PAGE`、`unitResolution.confirmed=false`，毫米宽深与面积在确认前为空。
异步补充生成独立的 `dimensionCalibration` 候选：后端优先定位外围长尺寸线，裁图读取整段标注；无法定位时提供四边放大图读取端点。比例由后端从尺寸文字/像素跨度计算，至少两条独立参考、严格多数且相对偏差在 3% 内，横纵矛盾时阻止自动应用。该阈值是本轮开发策略。

当前画布通过「两点校准比例」按已知长度手动确定比例。自动候选读取与确认接口保留在后端，适配层会记录无单位时的假设与参考线一致性。候选读取不改变设计稿。
原始 rooms/来源单位不被修改，重读标注不覆盖已有空间编辑；应用校准使全空间与关联排版确认失效。
`NEEDS_REVIEW` 表示需要核对几何和校准，并非已通过空间确认。
墙/门窗/柱/孔洞完整提取和完整 DesignScene 确认快照仍属于对应 Spatial 任务，不能由尺寸候选代替其验收。

## 5. 接口

- `POST /api/v1/vision/recognize`：multipart `file`，可选整数 `pageNumber`（从 1 开始）。
- `GET /api/v1/floor-plan/models`：返回 `defaultModel` 和已配置的 `models`。独立外部识别服务启用时返回空列表。
- `POST /api/v1/floor-plan/analyze`：multipart `image`/`cad`，可选 `pageNumber`、`modelId` 和 `background`（默认 false）。上传页对图片/PDF 发送 `background=true`，内置模型入口立即返回 analysisId/taskId，后台继续处理。CAD 使用独立解析服务并可选择后台执行，外部识别服务保持同步，两者均只接受未指定视觉模型的请求。
- `GET /api/v1/floor-plan/{analysisId}`：返回状态、错误、预览、房间、单位、识别模型及 processing。analyzing 时可先返回标准底图。
- `POST /api/v1/floor-plan/{analysisId}/dimension-calibration/recognize?analysisRevision=1`：从当前缓存标准图重读尺寸，不重识别房间。
- `GET /api/v1/floor-plan/{analysisId}/dimension-calibration?analysisRevision=1&assumedUnit=mm`：重验候选及单位，assumedUnit 允许 mm/cm/m。
- `POST /api/v1/floor-plan/{analysisId}/dimension-calibration/confirm`：JSON 为 `{ "analysisRevision": 1, "reportId": "当前报告ID", "assumedUnit": "mm" }`；服务端重验当前版本/图像/报告并返回确认凭据，不接受客户端任意比例。

- `POST /api/v1/office/floors/{floorId}/layout-reference/recognize`：multipart `image`（PNG 房间裁图）、`analysisId`、`revision`，可选 `hints`（图例名称与参考尺寸）和 `spaceContext`（裁图毫米宽深、房间宽深/净面积）。后端从准备后的裁图读取实际像素宽高，按裁图毫米计算 mm/px；仅当宽高比例偏差不超过 3%、面积量级合理且字段合法时注入提示词，否则降级为无比例识别，后端统一将结果置信度标为 `low`。返回裁图归一化家具框、方向、分组和置信度，不返回毫米或商品型号。

后台进度 `processing`（旧同步结果可为空）：

```json
{
  "stage": "RECOGNIZING",
  "startedAt": "2026-10-17T03:00:00Z",
  "updatedAt": "2026-10-17T03:00:01Z",
  "elapsedMs": 1000,
  "cacheHit": false,
  "timingsMs": { "prepare": 125 }
}
```

阶段为 QUEUED → PREPARING → RECOGNIZING → REFINING → SAVING → DONE，异常为 FAILED。timingsMs 仅在实际完成后增加 prepare/spaces/labels/contours/save；关闭轮廓校正时无 labels。spaces 与 labels 并行，不能相加作为识别总耗时；总用时包含排队和保存。完成/失败日志含分析 ID 和计时快照，不记录图片或密钥。分析状态可能先变 awaiting_confirm、进度尚为 SAVING，客户端应继续查询至 DONE/FAILED。识别期间后端拒绝房间确认及尺寸校准写入。

家具识别提示词位于 `backend/src/main/resources/prompts/vision/furniture-recognition.md`，`{{LEGEND_LIST}}` 注入图例清单，`{{SPATIAL_CONTEXT}}` 注入实际尺度或“未提供尺度”的回退说明。2026-12-11 起提示词要求模型选定一条图例记录后，以该记录固定 `widthMm/depthMm` 和方向生成 bbox：有有效尺度时按 crop 计算归一化宽深并保持可见中心，同一 `templateId` 多规格不得混用，不得按绘制大小、遮挡或截断缩放；缺少尺度时结果低可信且不能保证固定毫米尺寸。模型估算的毫米不写入输出、不落库，后端不覆写响应，前端仍按归一化 bbox × 裁图毫米换算。该规则仅为提示词约束，真实模型是否遵守并改善固定尺寸输出仍需固定样本验收，见 [LAYOUT-053](tasks/LAYOUT-053-reference-scale-context.md)。

`RSDP_VISION_URL` 模式保留旧文件转发协议，额外发送选定 `pageNumber`；外部服务是否实际选页/返回准确坐标由该服务契约核验。

## 6. 已执行与待执行验证

模型接入初期使用合成图片、两页 PDF 和模拟供应商响应验证请求、鉴权、选页与适配。
RECOG-003 已实测已有 `1.png`：标准图 2094 × 1269，22575 与 11470 两条参考形成约 12.098729 mm/px 候选，最大偏差约 0.10%，底部受遮挡参考被排除；图纸未确认应用。一次性 DB 副本验证了确认持久化、幂等及过期拒绝。具体哈希/证据与 48 项 Java、构建、UI 模拟检查见 [任务记录](tasks/RECOG-003-dimension-calibration.md)。
单张尺寸实测不等于房间识别或跨样本质量达标；需固定真实 PNG/PDF 样本与标注后按质量附件继续验收。

参考：[Qwen3-VL 能力](https://help.aliyun.com/zh/model-studio/qwen-vl-compatible-with-openai)、
[百炼 PDF 支持列表](https://help.aliyun.com/zh/model-studio/pdf-understanding)、
[PDFBox](https://pdfbox.apache.org/download)。

## 7. RECOG-004 合并后的识别补充规则

- 空间提示词、独立房名定位、尺寸证据、功能分区与家具识别提示词统一放入 `backend/src/main/resources/prompts/vision/` 并以首行 `<!-- prompt-version: x.y.z -->` 管理版本；识别结果通过 `promptVersions` 记录空间与房名定位提示词版本。
- 后台图片/PDF 任务的空间主请求与尺寸请求并行提交：空间草稿先保存并进入 `DONE`（带 `supplement.dimensions` 状态），尺寸完成后异步调用 `FloorPlanDimensionService.completeBackground` 更新为 `READY`，尺寸失败仅标记 `FAILED` 不推翻已完成的空间草稿。
- 非空间对象（通道/走道、电梯、公司背景墙、企业文化墙、产品展示柜等）在轮廓精修后再从最终 `rooms`、`unresolvedSpaces` 和对外 `independentLabelLocalization` 中剔除；轮廓精修与标签合并仍使用未提前删减的几何输入，避免破坏办公区开间拓扑。
- 功能分区分类请求只在模型名以 `qwen` 开头时附带 `enable_thinking=false`。
