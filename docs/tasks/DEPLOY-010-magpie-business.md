# DEPLOY-010 测试站按业务选择 Magpie 路由

2026-12-31 核对远程 main 的 7ca0479f 已包含在 test 的 f46a2f7d，Jenkins 测试任务第 45 次构建已发布该版本。以下改动仅在测试分支启用。生图、定位、审核与识别仍分别记录结果。

## 路由清单

Magpie 请求使用下表第一列加 `group/` 前缀。界面选项、业务模型 ID、能力和协议与原版相同。定位保留原有主备，其余组初始各使用原业务的一个模型。模型联通不保证返回的内容通过业务校验。

| 组名 | 业务 | 初始成员 |
| --- | --- | --- |
| office-location | 商品定位和重试 | Hydrogen → Qwen3-VL-Plus |
| office-drawing | 图纸识别 · PNG / PDF、尺寸与轮廓 | office-bailian/qwen4-max |
| office-zone | 图纸功能分区 | office-bailian/qwen4-max |
| office-layout | 参考原图摆位 | office-bailian/qwen3-vl-plus |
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

- [测试覆盖文件](../../deploy/compose.magpie.test.yaml) 只在测试流水线启用。应用经 Docker 内网 `https://magpie-office.internal:8443/v1` 访问 Magpie，按业务替换出站模型名。正式环境地址保持原请求。测试站没有启用 MiniMax 和商品向量索引，也不把其他供应商的未启用模型加入前端选项。
- 在远端 Magpie 管理后台维护组和供应商。Office-Test-Location 仅可列出并使用定位组。Office-Test-Business 的模型权限限制在上表其他组，不提供管理权限。密钥通过服务器 `/opt/magpie/secrets/office-test-{location,business}.key` 只读挂载。业务密钥用于替换应用原本读取的百炼和 Nano Banana 凭据。原始密钥不进入测试后端或镜像。
- 百炼异步生图与向量使用专属供应商 `office-dashscope`，地址为 `http://office-dashscope-bridge:8787/v1`，使用百炼 API 凭据。它与 `office-bailian` 共用额度，轮换时分别更新。仅在 Magpie 上游网络提供[协议转换](../../deploy/magpie-dashscope/server.mjs)，不映射主机端口。适配器接收 Magpie 选择的别名和提供商授权，向固定百炼 HTTPS 地址发起原生提交、任务查询或向量请求。原生错误作为请求结果交给业务，避免对提交结果未知的付费任务盲目重发。Magpie 中该类请求的 HTTP 200 仅说明协议传递完成，生图状态以百炼原生结果和 Office 任务为准。
- 异步组只允许对应的适配器别名，不与聊天模型混用。在途任务需要使用原供应商和凭据轮询，切换前需等待任务完成。NB3 使用支持图像输入和图像返回的聊天接口，返回网址时只允许原有下载域名。定位和审核不可和生图混组。
- [测试发布脚本](../../scripts/deploy.sh) 随版本归档覆盖文件和适配器代码。发布前检查两张外部网络、TLS、实际 Spring 配置和授权目录。适配器构建时执行模拟测试，容器健康后启动后端。旧版定位专用回退需要旧版镜像及其覆盖文件，并保留原测试机生图密钥和百炼配置。回退前先核对在途任务和数据库兼容性，不影响正式站。

## 验证

已在本机完成 168 项定向 Java 测试和 5 项 Node 模拟测试。隔离 Magpie 使用模拟供应商验证分组及大请求转发，真实网关验证了两份授权目录、图纸及审核小请求、异步任务查询以及新版 JAR 的预检。未将模拟测试作为业务出图验收。

10 个文字与视觉组的最小 JSON 请求均已通过。使用空白测试图验证尺寸识别时，Qwen4-Max 对原版尺寸提示词返回 HTTP 400。1.0.1 版明确要求 JSON 对象，普通模式和尺寸线候选模式经 `office-drawing` 均返回 HTTP 200 和 `dimensionReferences` 数组。此验证覆盖请求格式，实际尺寸精度需用有标注的图纸评估。另有 67 项图纸、提示词与尺寸服务测试通过。

第 46 次发布后，前厅样例的真实 NB3 生图、Qwen 质量审核和 Hydrogen 定位分别命中三个预定组，两个绑定商品均定位成功。第 47 次发布后，在测试镜像中加载实际配置，尺寸识别读出合成图中的 8000 mm，空间及组合的 Qwen 标准版与专业版均经对应组查询到测试任务的预期 UNKNOWN 状态。没有再付费提交 Qwen 图片。这两次构建的 Java 报告均为 1289 通过、151 跳过、0 失败。

替换适配器时发现旧版容器在空闲时仍等待 100 秒才被强制终止。服务现显式处理 SIGTERM，停止接收新请求并等待进行中的请求完成。隔离 Docker 验证了空闲退出和有请求时等待响应，两次均正常退出。Compose 的 100 秒上限仍用于保护在途调用。
