# RENDER-025 生图协议与供应商解耦

2026-12-26，重构和本地验证完成，待真实联调与账号验收。接续 [RENDER-024](RENDER-024-image-model-instances.md)。

输入为按协议配置的模型、参考图与历史任务，输出保持统一的模型目录和任务结果。目标是新增兼容网关只需配置；OpenAI 和 TTAPI 专用协议独立鉴权、提交、下载授权及资源管理，默认只启用前者接入 Nano Banana。旧路由仍可核对和查询，不自动重发。

## 实现

- 删除混合客户端。OpenAI 仅使用 Chat Completions 和实例后台线程池；TTAPI 使用独立的提交和查询接口。原 `gemini` 并不是 Google Gemini 原生协议。两者共用限长 HTTP、图片校验和 PNG 转换。
- 注册表按协议建实例。旧 `gemini` 列表和旧路由归到 `ttapi`，禁止新旧列表同时非空。新旧中转连接按组选择，直连使用独立凭据。精确 CDN 域名随实例配置，默认 OpenAI 不信任 TTAPI CDN。见[配置与迁移](../render-configuration.md#后端配置)。
- 保留业务任务流程、模型 ID 与历史快照；未更改数据库或前端业务代码。

## 验证记录

- JDK 21：`mvn -f backend/pom.xml "-Dtest=RenderImageModelRegistryTest,RenderImageModelResolverTest,DashScopeImageModelTest,MiniMaxImageModelTest,RenderImageHttpClientTest,OpenAiImageClientTest,TtapiImageClientTest,TtapiImageModelTest,OpenAiImageModelTest,RenderPreviewFilesTest,RenderPreviewServiceTest" test`：74 项全部通过。覆盖请求与凭据隔离、迁移与历史路由、限长、超时、中断、资源释放、图片校验和模拟下载、任务及审核。
- `mvn -f backend/pom.xml clean test` 成功：1135 项，0 失败、0 错误、144 跳过。
- `frontend/` 下 `pnpm build`、`pnpm e2e:render-preview` 通过，后者为模拟 API。
- `docker compose --env-file .env.example -f backend/docker-compose.yml config -q` 通过。`docker compose --env-file deploy/.env.example -f compose.deploy.yaml config -q` 首次因示例中必填变量为空被拒，在进程内为 `DASHSCOPE_API_KEY`、`RSDP_AUTH_SECRET`、`POSTGRES_PASSWORD` 设置测试占位值后通过，未启动容器。
- 未执行真实收费生图、业务图片上传、真实账号验收或部署。下一步在授权环境核对实际网关结果域名、直连轮询与历史任务。
