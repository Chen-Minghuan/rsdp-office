# RECOG-016 图纸识别模型切换

状态：PR #145 网关改造与合成图联调完成，真实业务图纸待验收

更新日期：2026-12-29

基线/交付版本：本地 `main`，基于 PR #145 的合并提交 `20aec72b`

关联：[图纸识别需求](../product-requirements.md#3-cadpdfpng-空间识别)、[识别配置](../vision-configuration.md)、[RECOG-007](RECOG-007-progressive-recognition.md)

## 目标与验收

- [x] 项目总览上传图片/PDF 后可按次选择 Qwen、Gemini 4 Neon、GPT-6.2 Sol。可选项由后端配置决定。DWG/DXF 继续进入独立 CAD 解析。
- [x] 同一次任务的空间、房名和尺寸使用同一模型。PDF 复用标准图转换、选页与坐标，结果保存模型和请求 ID。旧调用与外部识别服务兼容。
- [x] 后端校验模型选项及配置。失败明示原因并保留已有画布。确认覆盖、刷新续查和后台进度沿用现有机制。
- [x] Java 用模拟供应商验证协议和模型绑定，浏览器用模拟 API 验证请求及交互。使用无客户信息的合成图探测真实供应商，另记真实图纸业务验收。

## 2026-12-29 切换网关

- 复用 PR #145 的 `RSDP_RENDER_OPENAI_BASE_URL` / `RSDP_RENDER_OPENAI_API_KEY`，标准图纸链路统一采用 OpenAI 兼容的 `/v1/chat/completions`。删除图片/PDF 的 TTAPI 配置和协议调用。独立外部识别服务、CAD 几何解析及效果图继续使用各自入口。
- 新网关模型目录和真实图片请求确认 `gemini-4-neon`、`gpt-6.2-sol`、`qwen4-max` 可读图。旧 `qwen3-vl-plus` 请求返回 HTTP 404 `model_not_found`，Qwen 选项替换为 Qwen4-Max。历史记录保留原模型，重新识别使用当前下拉选项。
- 房名、尺寸、初始几何与功能分区统一使用本次固定的模型。标准 PNG、Java 墙线核查、尺寸比例、覆盖确认、后台进度和画布写入沿用原接口。

- 首轮新网关全链路联调 5/6 完成，Gemini PDF 第 2 页首次未完整结束。诊断复测在独立房名请求和 PNG 主请求分别得到 `finish_reason=length`，4,096 或 12,288 个输出 token 全计为推理。Gemini 图像请求声明低推理档并为推理增加输出预算，保持对截断结果的显式失败处理。
- Java `mvn -f backend/pom.xml package` 共 1,139 项，990 通过、149 跳过，0 失败、0 错误。`pnpm build`、`pnpm e2e:vision`、`pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition` 通过，UI 回归使用模拟 API。两份 Compose 配置检查、变更文档相对链接及 `git diff --check` 通过。

- 最终使用隔离 PostgreSQL 真实调用网关，三个模型在同一合成图的 PNG 与 PDF 第 2 页均通过。六个结果都保存标准底图，并返回正确的两个房名和对应功能分区。Gemini 补足预算后，PNG 和 PDF 两次复测均完成且比例证据为 READY。Qwen 和 GPT 的 PNG 比例证据为 READY，PDF 为 INSUFFICIENT，均保留待校准状态。仅验证本次图纸对比，不作为真实项目准确率结论。

- 本机网关密钥使用模式 0600 的私有配置文件。更新后的 Java 后端已重启，本机健康检查通过。

## 2026-12-29 合并 PR #145

- 本地 `main` 的合并提交为 `20aec72b`（PR 分支提交 `bcbe1cf7`）。图纸识别改造单独提交。两个入口读取同一套 OpenAI 网关环境变量。
- 合并版本的 Java 打包共 1,331 项，1,182 通过、149 跳过，0 失败、0 错误。前端生产构建、两份 Compose 配置检查通过。
- 通过模拟 API 验证图纸识别、项目总览上传、覆盖识别、效果预览、正式出图入口和主工作流。
- 白模专项停在查找「关闭 3D 预览」按钮，模拟冒烟停在点击不可见的工位选项。单独构建只包含 PR #145 的版本，两项均在相同步骤失败。
- 在独立 PostgreSQL 中从合并前版本升级，原测试楼层仍可访问，效果图下载迁移新增五个字段。识别接口返回三个图纸模型，效果图目录列出 OpenAI 协议的 Nano Banana 3。本轮合并验证到模型目录，真实计费生图和业务验收待执行。
- 本机前后端已重启。8082 健康检查为 UP，本地 PostgreSQL 已有全部五个迁移字段，3001 产品画布返回 HTTP 200。

## 原 TTAPI 方案与验证（2026-12-22）

- 项目总览从模型接口读取已配置选项，默认优先 Qwen3-VL-Plus。已有空间时固定选择并先确认覆盖。外部识别服务与未传模型的调用沿用原入口。
- Gemini 4 Neon 使用 TTAPI 原生 GenerateContent 协议，GPT-6.2 Sol 使用 TTAPI Chat Completions。图纸专用密钥可选，本机复用已配置的效果图 TTAPI 密钥。
- 后台任务固定模型，复用 PDF 转图、标准图缓存、房名定位、轮廓核查和尺寸校准。识别记录保留选择的模型、响应模型与请求 ID。

## 验证

- Java 全量 `mvn -f backend/pom.xml test` 共 1,095 项，959 项通过，136 项按环境跳过，0 失败、0 错误。包含供应商鉴权、请求格式、同任务房间及房名模型绑定、可用模型和旧调用检查。
- `pnpm build`、`pnpm e2e:vision`、`pnpm e2e:overview-upload`、`pnpm e2e:overwrite-recognition` 通过。浏览器回归使用模拟 API。首次覆盖测试更换图纸时碰到前一上传未完成，等待上传完成后复跑通过。
- `pnpm e2e:workflows` 停在重新进入房间后的选品页签断言，`MOCK_API=1 pnpm e2e:smoke` 停在空间工具提示文案断言。用独立目录构建未改动的 HEAD 并运行两个脚本，均重现同一断言，未计通过。
- 隔离 PostgreSQL 及真实供应商调用。同一张双房间合成图以 PNG 和两页 PDF 的第 2 页分别运行三个模型，六次任务均完成，均返回 MEETING ROOM 和 OFFICE 以及底图。以下时间包括排队、图像处理和保存。

| 模型 | PNG 耗时 | PDF 耗时 | PNG / PDF 尺寸参考 |
| --- | ---: | ---: | --- |
| Qwen3-VL-Plus | 9.7 秒 | 9.4 秒 | 可复核 / 不足 |
| Gemini 4 Neon | 31.5 秒 | 32.0 秒 | 可复核 / 可复核 |
| GPT-6.2 Sol | 6.5 秒 | 6.9 秒 | 可复核 / 可复核 |

- 一张合成图仅验证联通、选页、模型切换和结果适配，真实图纸的轮廓质量、识别完整性和比例仍待业务验收。测试未写入现有项目。
- 本机 Java 后端已重启，8082 健康检查通过，前端 3001 返回 HTTP 200。两份 Compose 配置解析通过，部署配置校验使用占位密钥。未部署至远程环境。
- CAD 解析器无代码变化，本轮未运行 .NET 测试。
