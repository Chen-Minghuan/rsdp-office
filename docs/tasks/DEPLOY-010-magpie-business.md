# DEPLOY-010 测试站按业务选择 Magpie 路由

2026-12-31 核对远程 main 的 7ca0479f 已包含在 test 的 f46a2f7d，Jenkins 测试任务第 45 次构建已发布该版本。以下改动仅在测试分支启用。生图、定位、审核与识别仍分别记录结果。

## 路由清单

Magpie 请求使用下表第一列加 `group/` 前缀。商品定位保留原有主备。可选业务按具体选择各设独立组，避免同一业务的不同模型实际都调用同一个上游。

- 图纸沿用主分支四项及其顺序，默认 GPT-6.2 Astra。识别、房名、尺寸及图纸分区沿用本次选择。CAD 等没有识别模型的分区使用通用视觉模型。
- 空间预览首次进入优先 Nano Banana 3，支持改选 Qwen Image 3.0、Pro、MiniMax H3 和 Highspeed。商品组合使用独立的五组，由用户选定模型。
- 参考摆位恢复 `gemini-hydrogen` 为首选。仅测试覆盖文件启用主分支预留的 `qwen-vision` 实例，保留原先可用的百炼选项。界面会记住选择。定位与摆位各自授权。
- 通用视觉审核和商品理解沿用项目与测试机的 `RSDP_VISION_MODEL=qwen3-vl-plus`。未配置时主分支代码默认值为 qwen3-vl-max，现有百炼账号对此模型返回 404。需求摘要、决策卡和空间解析仍用各自原配置。

| 组名 | 业务 | 初始成员 |
| --- | --- | --- |
| office-location | 商品定位和重试 | Hydrogen → Qwen3-VL-Plus |
| office-drawing | 图纸识别 · PNG / PDF、尺寸与轮廓 | office-bailian/qwen4-max |
| office-zone | 图纸功能分区 | office-bailian/qwen4-max |
| office-layout | 参考原图摆位 · Qwen Vision | office-bailian/qwen3-vl-plus |
| office-layout-hydrogen | 参考原图摆位 · Hydrogen（默认） | ai2-tokenspace-net/gemini-4-hydrogen |
| office-zone-vision | CAD 和未指定图纸模型的功能分区 | office-bailian/qwen3-vl-plus |
| office-drawing-neon | 图纸识别、房名、尺寸与轮廓 · gemini-4-neon | ai2-tokenspace-net/gemini-4-neon |
| office-zone-neon | 图纸功能分区 · gemini-4-neon | ai2-tokenspace-net/gemini-4-neon |
| office-drawing-sol | 图纸识别、房名、尺寸与轮廓 · gpt-6.2-sol | ai2-tokenspace-net/gpt-6.2-sol |
| office-zone-sol | 图纸功能分区 · gpt-6.2-sol | ai2-tokenspace-net/gpt-6.2-sol |
| office-drawing-astra | 图纸识别、房名、尺寸与轮廓 · gpt-6.2-astra（默认） | ai2-tokenspace-net/gpt-6.2-astra |
| office-zone-astra | 图纸功能分区 · gpt-6.2-astra（默认） | ai2-tokenspace-net/gpt-6.2-astra |
| office-bundle-h3 | 商品组合生图 · MiniMax-H3-Image | office-minimax/office-h3-native |
| office-bundle-h3-fast | 商品组合生图 · MiniMax-H3-Image-Highspeed | office-minimax/office-h3-fast-native |
| office-render-h3 | 空间效果图 · MiniMax-H3-Image | office-minimax/office-h3-native |
| office-render-h3-fast | 空间效果图 · MiniMax-H3-Image-Highspeed | office-minimax/office-h3-fast-native |
| office-audit | 效果图审核 · 质量、几何和家具实例 | office-bailian/qwen3-vl-plus |
| office-product-understanding | 商品图理解与材质识别 | office-bailian/qwen3-vl-plus |
| office-product-import | 商品导入与材质建议 | office-bailian/qwen3-vl-plus |
| office-requirements | 项目需求摘要 | office-bailian/qwen3-vl-plus |
| office-decisions | 项目需求决策卡 | office-bailian/qwen3-vl-plus |
| office-space | 空间结构解析 | office-bailian/qwen3-vl-plus |
| office-ocr | 附件文字识别 | office-bailian/qwen3-vl-plus |
| office-render-nb3 | 空间效果图 · Nano Banana 3 | ai2-tokenspace-net/gemini-nano-banana-3 |
| office-render-qwen | 百炼异步生图 · 标准版 · qwen-image-3.0 | office-dashscope/office-qwen-3-native |
| office-render-qwen-pro | 百炼异步生图 · 专业版 · qwen-image-3.0-pro | office-dashscope/office-qwen-3-pro-native |
| office-embedding | 商品多模态向量 · 预留 · multimodal-embedding-v1 | office-dashscope/office-vector-native |
| office-bundle-nb3 | 商品组合生图 · Nano Banana 3 | ai2-tokenspace-net/gemini-nano-banana-3 |
| office-bundle-qwen | 商品组合生图 · qwen-image-3.0 | office-dashscope/office-qwen-3-native |
| office-bundle-qwen-pro | 商品组合生图 · qwen-image-3.0-pro | office-dashscope/office-qwen-3-pro-native |

## 运行与维护

- [测试覆盖文件](../../deploy/compose.magpie.test.yaml) 只在测试流水线启用。应用经 Docker 内网 `https://magpie-office.internal:8443/v1` 访问 Magpie，按业务和选择替换出站模型名。商品向量索引维持关闭。正式环境不加载该文件。
- 内网适配器也提供 `http://office-dashscope-bridge:8787/minimax/v1`，由独立供应商 `office-minimax` 持有 MiniMax 中国站授权。它只向固定的 HTTPS 图片编辑端点提交单次任务，原生调用期限为 605 秒，Java 使用 615 秒，内网 HTTPS 代理读取上限为 625 秒。不要在百炼和 MiniMax 之间混用别名或密钥。业务密钥共授权 29 个组，包含预留的向量组。
- 在远端 Magpie 管理后台维护组和供应商。Office-Test-Location 仅可列出并使用定位组。Office-Test-Business 的模型权限限制在上表其他组，不提供管理权限。密钥通过服务器 `/opt/magpie/secrets/office-test-{location,business}.key` 只读挂载。业务密钥用于替换应用原本读取的百炼、共享网关和 MiniMax 凭据。原始密钥不进入测试后端或镜像。
- 百炼异步生图与向量使用专属供应商 `office-dashscope`，地址为 `http://office-dashscope-bridge:8787/v1`，使用百炼 API 凭据。它与 `office-bailian` 共用额度，轮换时分别更新。仅在 Magpie 上游网络提供[协议转换](../../deploy/magpie-dashscope/server.mjs)，不映射主机端口。适配器接收 Magpie 选择的别名和提供商授权，向固定百炼 HTTPS 地址发起原生提交、任务查询或向量请求。原生错误作为请求结果交给业务，避免对提交结果未知的付费任务盲目重发。Magpie 中该类请求的 HTTP 200 仅说明协议传递完成，生图状态以百炼原生结果和 Office 任务为准。
- 异步组只允许对应的适配器别名，不与聊天模型混用。在途任务需要使用原供应商和凭据轮询，切换前需等待任务完成。NB3 使用支持图像输入和图像返回的聊天接口，返回网址时只允许原有下载域名。定位和审核不可和生图混组。
- [测试发布脚本](../../scripts/deploy.sh) 随版本归档覆盖文件和适配器代码。发布前检查两张外部网络、TLS、实际 Spring 配置和授权目录。适配器构建时执行模拟测试，容器健康后启动后端。旧版定位专用回退需要旧版镜像及其覆盖文件，并保留原测试机生图密钥和百炼配置。回退前先核对在途任务和数据库兼容性，不影响正式站。

## 验证

已在本机完成 168 项定向 Java 测试和 5 项 Node 模拟测试。隔离 Magpie 使用模拟供应商验证分组及大请求转发，真实网关验证了两份授权目录、图纸及审核小请求、异步任务查询以及新版 JAR 的预检。未将模拟测试作为业务出图验收。

10 个文字与视觉组的最小 JSON 请求均已通过。使用空白测试图验证尺寸识别时，Qwen4-Max 对原版尺寸提示词返回 HTTP 400。1.0.1 版明确要求 JSON 对象，普通模式和尺寸线候选模式经 `office-drawing` 均返回 HTTP 200 和 `dimensionReferences` 数组。此验证覆盖请求格式，实际尺寸精度需用有标注的图纸评估。另有 67 项图纸、提示词与尺寸服务测试通过。

第 46 次发布后，前厅样例的真实 NB3 生图、Qwen 质量审核和 Hydrogen 定位分别命中三个预定组，两个绑定商品均定位成功。第 47 次发布后，在测试镜像中加载实际配置，尺寸识别读出合成图中的 8000 mm，空间及组合的 Qwen 标准版与专业版均经对应组查询到测试任务的预期 UNKNOWN 状态。没有再付费提交 Qwen 图片。这两次构建的 Java 报告均为 1289 通过、151 跳过、0 失败。

替换适配器时发现旧版容器在空闲时仍等待 100 秒才被强制终止。服务现显式处理 SIGTERM，停止接收新请求并等待进行中的请求完成。隔离 Docker 验证了空闲退出和有请求时等待响应，两次均正常退出。接入 H3 后，Compose 停机等待上限扩展为 620 秒，空闲时无需等待。
