# RENDER-023 生图模型统一接入层

状态：已完成重构及本地验证，待真实供应商联调与账号验收
更新日期：2026-12-25
基线/交付版本：`4d628c7f`，工作区未提交
关联：RENDER-015、RENDER-019、RENDER-021、[生图配置](../render-configuration.md)

## 目标与验收

仅重构效果图弹窗对应的生图接口和调用链。以配置的模型 ID、供应商连接和协议选择统一 Client；将模型能力返回给弹窗；保留三种现用模型的生成、任务查询、图片落盘、历史显示和提示词行为。

- [x] 新增模型注册表、协议 Client 工厂和能力描述。
- [x] 现有 DashScope、MiniMax、TTAPI/OpenAI 网关进入统一提交/结果路由。
- [x] 弹窗用能力字段控制构图、软装、逐件审核和状态文案。
- [x] 当前生图提示词迁移到 Markdown 资源。
- [x] 适配既有 Java 服务测试夹具并通过 Java 全量测试（144 项跳过）。
- [ ] 真实供应商联调和真实账号业务验收。

## 实施与验证

- `providers.<format>` 按请求格式配置一组地址、密钥、能力和 `models` ID 列表。模型 ID 同时作为界面显示名和请求的 `model` 参数；同格式的多个模型共用一个 Client。格式 key 和 Factory 采用相同的大小写规范化规则。重复格式、重复模型、未知格式及能力冲突在注册时拒绝。
- 统一调用契约收敛到 `RenderImageClient`；DashScope、MiniMax、Gemini 和 OpenAI 兼容协议由具体 Client 直接实现，移除仅做转发的 `RenderImageModelAdapter` 及四个 Adapter 包装类。
- 模型目录直接逐项返回所有已启用且本地连接配置完整的模型，不因供应商相同或有变体而隐藏模型项。
- 不再配置全局默认模型；打开弹窗后保持未选择，用户选定模型前不能生成。旧 `RSDP_RENDER_MODEL` 不再用于效果图选择。
- 新任务快照保存 `modelOption` 和 `modelRoute.format`，轮询核验格式和提交地址。旧 `protocol` 仅供历史读取，`ttapi` 映射为 `gemini`，`openai` 规范为 `openAI`。已完成的记录不必迁移。
- 删除独立协议字段、顶层连接回退、`TtapiImageClient` 别名和自动推断。Compose 与示例不再设置旧协议和默认模型变量。原生网关部署需先迁移模型列表与地址，详见[迁移说明](../render-configuration.md#后端配置)。
- `OpenAiImageClient` 的 URL 结果复用 `downloadTtapi` 及其网关域名和图片校验；MiniMax 线程池和 HTTP 连接由统一 `close()` 释放。注册失败时关闭已创建的 Client。

### 收尾前验证记录（历史）
- `pnpm build` 通过；`pnpm e2e:render-preview` 通过，使用模拟 API；mock 模型显示名与配置模型 ID 一致。
- `mvn -f backend/pom.xml -DskipTests compile` 使用 Java 21 运行；当前工作区仍有既有 Lombok/实体编译错误，未得到成功构建。
- `mvn -f backend/pom.xml -DskipTests test-compile` 失败：现有客户端与 `RenderPreviewServiceTest` 仍调用重构前构造器及模型选项 API，需迁移测试夹具；该结果不代表生图链路行为测试通过。
- `mvn -f backend/pom.xml -Dmaven.test.skip=true spring-boot:run` 启动成功并完成 Spring/数据库初始化，`http://localhost:8082/actuator/health` 返回 200；未登录访问模型接口返回 401（符合权限门禁）。启动检查进程已停止。
- `git diff --check` 通过；尚未做真实生图或账号登录后的模型列表联调。
- 默认选择已移除：`/models` 不返回 `defaultModel`，前端不按列表顺序自动选中第一个模型。

### 2026-12-25 收尾验证

- JDK 21：`mvn -f backend/pom.xml -DskipTests compile`、`mvn -f backend/pom.xml -DskipTests test-compile` 通过，原 77 个测试编译错误已消除。业务测试使用真实注册表、解析器和模拟 Client。首次专项运行因 Mockito 嵌套打桩报错，修正夹具后重跑通过。
- `mvn -f backend/pom.xml "-Dtest=RenderImageModelRegistryTest,RenderImageModelResolverTest,QwenImageClientTest,MiniMaxImageClientTest,RenderImageProviderClientTest,GeminiImageClientTest,OpenAiImageClientTest,RenderPreviewServiceTest" test`：68 项通过，无跳过。覆盖实际 YAML 绑定（模拟凭据）、按格式选取 Client、能力限制、显式选模、URL/内嵌图片、历史路由、模型移除后读取、幂等与审核。未访问生图供应商。
- `mvn -f backend/pom.xml clean test`：重新编译 414 个主源文件、140 个测试源文件，1129 项，0 失败、0 错误、144 跳过。跳过项不作为真实集成证据。
- `frontend/` 下 `pnpm build` 和 `pnpm e2e:render-preview` 通过，后者为模拟 API 的 UI 回归。两份 Compose 使用占位环境值执行 `docker compose -f <文件> config --quiet` 均通过，未启动部署。`git diff --check` 与本次变更的文档相对路径检查通过。

## 交付与下一步

下一步在获准的真实环境中核对登录后模型列表、原生异步和中转后台生图、历史任务与实际图片。尚未执行真实收费生图、账号业务验收或发布，不标记已验收。
