# RENDER-019 TTAPI gemini-nano-banana-3 效果图

2026-12-16 已接入并完成合成会议室联调。真实项目的建筑、布局和商品还原待业务核对。

- Java 后端从 `RSDP_RENDER_TTAPI_API_KEY` 读取专用密钥，配置后在概念预览和正式效果图中提供 `gemini-nano-banana-3`。本机私有配置将它设为默认模型。
- 普通生成复用固定机位白模、实例平面图和现有可用商品参考板。按既有房间快照校验排版，提交一张 3:2、1K 效果图。白模截图不可用时沿用后端结构参考。
- TTAPI 异步任务 ID 和提交请求 ID 跟随预览保存。轮询按已保存模型调用相应供应商。下载限于 TTAPI 官方结果域名，经现有图片校验后保存为 PNG。下载失败时可以再次查询同一已提交任务。
- 环境变量、接口和操作入口见[生图配置](../render-configuration.md)。供应商参数见 [TTAPI Nano Banana 3](https://ttapi.io/models/gemini-nano-banana-3)。

## 验证

- `mvn -f backend/pom.xml test` 共 959 项，835 项通过，124 项按环境跳过。新增回归覆盖 TTAPI 模型选择、排队、下载失败后重查和请求幂等。`pnpm build` 通过。
- `pnpm e2e:render-preview` 和 `pnpm e2e:scheme-render-entries` 通过，使用模拟 API。效果图专项覆盖下拉选择、白模截图和任务结果。`pnpm e2e:workflows` 停在仍期待「空间设计／产品选型」的导航断言，`MOCK_API=1 pnpm e2e:smoke` 停在「选择 / 缩放」旧控件。
- TTAPI 直连使用合成平面图完成生成，返回 2 quota。Office 在隔离 PostgreSQL 中使用合成会议室完成提交、同请求重放、轮询、历史回读和下载，成图为 1248 × 832 PNG。样图保留一桌四椅，近侧半透明墙在成图中呈玻璃效果。真实商品参考图和正式方案待实测。
- 本机工作台 3001 和新版 Java 后端 8082 健康检查通过。真实账号的浏览器生图未验收，本机引导账号的登录检查返回 401。未发布到远程环境。

## 2026-12-24 请求地址改为可配置

- 请求基地址默认改为 `https://ai2.tokenspace.net.cn`，可通过 `RSDP_RENDER_TTAPI_BASE_URL` 覆盖；仅接受有效的 https 地址，任务的 `providerBaseUrl` 保存实际使用的基地址。提交与查询路径仍为 `/gemini/image/generate`、`/gemini/image/fetch?jobId=…`。
- 结果图片下载保留 TTAPI 官方结果域名，并允许当前配置的请求基地址域名；其他域名仍拒绝。
- 模型的界面显示名、错误提示与当前配置文档统一改为 `gemini-nano-banana-3`；任务保存的 `model` 字段原本就是该 ID。
- 验证：`mvn -f backend/pom.xml test` 1110 项，0 失败、0 错误、144 项按环境跳过；`pnpm build` 通过。`pnpm e2e:render-preview` 停在既有失效选择器 `functional-category-workstation`（第 143 行）；临时跳过该两行后同一脚本模拟回归通过，包含模型下拉框显示并选择 `gemini-nano-banana-3`。真实生图未执行，本地后端未重启。

## 2026-12-24 适配 OpenAI 接口

### 背景与网关探测结论（只读探测 + 1 次合成图真实生图）

- 实测 `https://ai2.tokenspace.net.cn` 为 **New API** 中转网关（HTML `<title>New API</title>`），不是 TTAPI 原生服务：`GET /gemini/image/fetch?jobId=...` 返回 HTTP 200 `text/html` 前端页面，无 `/gemini/image/*` 路由。原代码用 `TT-API-KEY` 请求 `/gemini/image/generate` 会解析 HTML 失败。
- 提供的 key（51 位）在 `.env` 的 `RSDP_RENDER_TTAPI_API_KEY` 中已配置且一致；以 `Authorization: Bearer` 调用 `GET /v1/models` 和 `GET /v1beta/models` 均返回 200，鉴权有效。
- 该网关 `/v1/models` 中存在 `gemini-nano-banana-3`，元数据为 `owned_by=openai`、`supported_endpoint_types=["openai"]`（OpenAI chat completions 接口，不是 `image-generation` 或 `gemini` 端点）。
- 用合成测试 PNG 对 `POST https://ai2.tokenspace.net.cn/v1/chat/completions` 做了 1 次真实最小生图：12.1 秒返回 HTTP 200 `chat.completion`，图片位于 `choices[0].message.content` 的 `![image](data:image/jpeg;base64,...)`（约 666 KB JPEG），`id` 形如 `chatcmpl-...`。样本图人工查看为正常办公室写实图。

### 改动

- `RenderProperties.Ttapi` 新增 `protocol`（`auto` 默认，`RSDP_RENDER_TTAPI_PROTOCOL` 可配 `openai`/`ttapi`）；`auto` 下官方 `api.ttapi.org`/`api.ttapi.io` 走原 TTAPI 异步协议，其余基地址走 OpenAI 兼容接口。`backend/docker-compose.yml`、`compose.deploy.yaml`、`.env.example`、`deploy/.env.example` 同步透传/示例。
- `TtapiImageClient` 新增 `openAiMode()`、`openAiEndpoint()`（自动处理基地址是否带 `/v1`）、`generateOpenAi()` 与 `openAiRequest()`：`Authorization: Bearer` 头，`POST /v1/chat/completions`（`model=gemini-nano-banana-3`、`stream=false`），文本附 3:2 画幅提示、多参考图以 `image_url` base64 数组发送；超时 5 分钟、响应体上限 28MB，内置最多 2 线程的后台池（`DisposableBean` 关闭）。解析兼容 `message.images`、`content` 多模态数组、Markdown `data:` 图片、`https://` 链接及 `data[].b64_json`；base64 图片校验像素上限（≤2000 万）后转 PNG，非 JSON/HTML、401/403/402/429/4xx 及纯文本拒答均返回明确中文业务错误，错误详情截断附带便于排查。
- `RenderPreviewService`：OpenAI 模式下复用 MiniMax 的后台线程模式（立即返回 `SUBMITTING` 记录，后台执行 `generateOpenAi` → `savePngResult` 或 `downloadTtapi` → `SUCCEEDED` → `auditResult`），`submission` 租约 10 分钟大于 5 分钟超时；`auditPending` 纳入 OpenAI 模式的 banana 任务，保证前端轮询到审核完成。幂等（`clientChangeId`）、快照一致性、方案确认绑定、防重复计费逻辑不变。
- `RenderPreviewDialog.vue`：`gemini-nano-banana-3` 的 `SUBMITTING` 状态文案改为「生成中」（后台同步生图期间不再显示「正在提交」）。

### 验证记录（区分构建、单测、真实网关与未执行项）

- `mvn -f backend/pom.xml test`：**1117 项，0 失败、0 错误、144 项按环境跳过，BUILD SUCCESS**。新增覆盖协议自动/强制选择、`/v1` 拼接、Bearer 头且无 `TT-API-KEY` 头、Markdown JPEG data URI 转 PNG、`message.images`/`content` 数组/`b64_json` 解析、HTML/401/400/纯文本拒答/非 https URL 拒绝，以及 `RenderPreviewService` OpenAI 模式后台执行成功落盘+审核、URL 结果下载、失败置 `FAILED` 后轮询不自动重发生图。
- `frontend/` 下 `pnpm build`：通过。`pnpm e2e:render-preview` 原脚本仍停在既有失效选择器 `functional-category-workstation`（第 143 行，与本次改动无关）；在临时副本跳过第 143–144 行后同一模拟回归通过（`Render preview and canvas overlap mock UI passed`），临时文件已删除。
- 真实网关：单张合成图经 `/v1/chat/completions` 真实生成成功（12.1s，返回 JPEG，转 PNG 链路已由单测覆盖同一 `toPng`/`decodeOpenAi` 逻辑）。
- 本机 8082 后端（IDEA 启动，PID 12628）启动于 `2026-12-24 15:30:11`，晚于新代码编译产物（`15:30:10.898`），已加载含 `openAiMode`/`generateOpenAi` 的类；前端 3001 正在运行，可直接在弹窗选择 `gemini-nano-banana-3` 实测。
- 未执行/阻塞项：额外编写的「读取 `.env` 密钥并上传本地 `uploads/` 真实商品图做 3 图直连探针」临时脚本被自动权限策略以 Data Exfiltration 拦截，未换方式执行；多参考图（>1 张）在真实网关上的效果、完整浏览器登录点击生成的业务验收、TTAPI 官方直连回归均未在本次执行。
