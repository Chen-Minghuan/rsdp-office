# RENDER-024 按协议分组的生图模型实例

2026-12-26，重构及本地验证完成，待真实联调和账号验收。接续 [RENDER-023](RENDER-023-image-model-adapter.md)，仅调整效果图生图链路。

输入是四种协议各自的模型列表，输出是可选模型目录、独立实例和统一任务结果。验收要求：同协议同名不同地址可独立选用，配置和能力互不影响，旧任务可读、路由变更不误查、不重发。验证使用 JDK 21 专项及全量测试、前端构建、模拟效果图回归和文档检查；真实生图另行验收。

## 实现

- [按协议迁移模型列表](../render-configuration.md#后端配置)，保留原模型 ID、环境变量和接口格式。每个列表项对应一个 `RenderImageModel`，不可变设置绑定实际请求名、地址、密钥和能力。未引入 LangChain4j 依赖。
- 统一生成请求仅含参考图、提示词和参数；后台生成、异步轮询、结果落盘和审核沿用原流程。提交记录包含 ID 和地址，快照保留模型选项、协议和实际请求名，不保存密钥。旧快照按原 ID 作为请求名，轮询拒绝路由变化。

## 验证记录

- 初次专项测试编译发现旧连接变量，修复后有 1 项旧断言将读取模型元数据当作生图调用。改为验证无效输入不会提交、调度任务或插入记录。
- JDK 21：`mvn -f backend/pom.xml "-Dtest=RenderImageModelRegistryTest,RenderImageModelResolverTest,DashScopeImageModelTest,MiniMaxImageModelTest,RenderImageProviderClientTest,GeminiImageModelTest,OpenAiImageModelTest,RenderPreviewServiceTest" test`：68 项通过，无跳过。覆盖同名跨地址、同地址多模型、密钥和参数隔离、配置绑定、旧配置拒绝、资源释放、任务与历史路由。
- `mvn -f backend/pom.xml clean test`：1129 项，0 失败、0 错误、144 跳过。`frontend/` 下 `pnpm build`、`pnpm e2e:render-preview` 通过，后者使用模拟 API。`git diff --check` 通过。
- 未执行真实收费生图、真实账号验收及部署。下一步在授权环境核对登录后模型目录、远程轮询、本地后台生成和历史任务。
