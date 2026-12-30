# RENDER-037 商品定位切换 Gemini 4 Hydrogen

2026-12-28，已实现，待真实样本验收。接续 [RENDER-036](RENDER-036-product-location.md)。

将整图、局部补查和历史重新定位统一切到独立的 `gemini-4-hydrogen` 图片识别客户端。使用 Nano Banana 3 的 OpenAI 连接、现有定位提示词、成图与 F 编号图，输出原有 `product-hotspots-v2` 快照，不改质量审核或生图模型目录。

验收：模拟 HTTP 核对连接、请求格式、响应和异常；Java 回归核对整图与局部坐标、历史重定位失败保留、Qwen 审核及生图目录隔离。真实定位准确率按 RENDER-036 的人工标注指标另验。

## 首次切换及验证

- `RenderPreviewService` 在启动识别批次时确定连接实例 ID，整图与局部均经 `RenderProductLocationService` 调用 `GeminiVisionClient`，不回退到 Qwen。按 [连接配置](../render-configuration.md) 解析地址和密钥，响应模型和请求 ID 写入 `requests`，不将密钥写入快照。
- JDK 21：客户端、商品定位、商品审核、预览服务与模型目录专项 144 项全部通过。`mvn -f backend/pom.xml test` 全量 1269 项，1125 通过、144 跳过、0 失败、0 错误。模拟请求覆盖多实例、旧连接、Bearer、多图顺序、JSON 解析、截断与服务异常。文档相对链接与 `git diff --check` 通过。
- 网关只读模型列表包含 `gemini-4-hydrogen`，未发送真实识别或生图请求。未改前端，未运行前端构建、UI 回归或真实业务验收。

## 2026-12-28 处理输出截断与错误诊断

后续只读排查发现，25 件实例的实际成图已保存，质量审核通过，但定位结果为 `UNAVAILABLE`。15:23:01、15:24:00、15:25:54 三次网关记录均为 4189 输入、4096 输出 Token，返回模型为 `gemini-4-hydrogen-xhigh`。输出恰好用满旧上限，疑似截断；旧记录缺少 `finish_reason`，不能据此确认根因。

- 本次按整图/局部分别计算预算，25 件整图上限提高到 16384。默认请求 `medium`，网关若明确拒绝推理参数，设置 `RSDP_RENDER_LOCATION_REASONING_EFFORT=off` 后重启后端即可省略该字段。见 [配置与费用](../render-configuration.md)。不因失败自动增加请求。
- 拒绝截断和残缺 JSON，只解析正常结束的文本或文本块，不读取推理内容作为观察。整图失败写入具体 `locationError`，局部失败在定位详情展示；保留旧有效框。诊断元数据见 [架构](../architecture.md)。
- JDK 21 专项 159 项通过，追加快照过滤及配置绑定断言后执行 `mvn -f backend/pom.xml test`，全量 1285 项，1141 通过、144 跳过、0 失败、0 错误。模拟覆盖 25 件完整定位、局部失败保留、`length` 截断、空正文、格式异常、鉴权、请求拒绝、限流和超时。
- 前端 `pnpm build` 通过，有分包大小及依赖弃用等警告；`pnpm e2e:render-preview` 模拟通过，覆盖限流、截断后保留上次结果及 25 个框。两份 Compose 配置解析及 `off` 传递检查通过，未启动服务。
- 本轮不向网关上传真实图片，不新增付费调用。人工验收时重启 Java 后端，在原 25 件成图点击「重新定位商品」，核查返回模型、实际 Token、结束原因、有效框数和人工标注对应性。网关是否接受并执行 `medium`、实际成本与定位准确率待实测。
