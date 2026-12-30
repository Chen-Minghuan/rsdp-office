# RENDER-025 生图协议与供应商解耦

2026-12-26，重构和本地验证完成，待真实联调与账号验收。接续 [RENDER-024](RENDER-024-image-model-instances.md)。

输入为按协议配置的模型、参考图与历史任务，输出保持统一的模型目录和任务结果。目标是新增兼容网关只需配置；OpenAI 和 旧异步供应商 专用协议独立鉴权、提交、下载授权及资源管理，默认只启用前者接入 Nano Banana。现行配置见[效果图配置](../render-configuration.md)。退役协议的已保存成图仍可打开，未完成任务不会自动重发。

## 实现

- 删除混合客户端。OpenAI 仅使用 Chat Completions 和实例后台线程池；旧异步供应商 使用独立的提交和查询接口。原 `gemini` 并不是 Google Gemini 原生协议。两者共用限长 HTTP、图片校验和 PNG 转换。
- 注册表按协议建实例。现行模型列表按 `dashscope`、`minimax` 和 `open-ai` 配置。精确 CDN 域名随实例配置。见[配置与迁移](../render-configuration.md#后端配置)。
- 保留业务任务流程、模型 ID 与历史快照；未更改数据库或前端业务代码。

## 验证记录

- JDK 21：当时的 Java 定向测试：74 项全部通过。覆盖请求与凭据隔离、迁移与历史路由、限长、超时、中断、资源释放、图片校验和模拟下载、任务及审核。
- `mvn -f backend/pom.xml clean test` 成功：1135 项，0 失败、0 错误、144 跳过。
- `frontend/` 下 `pnpm build`、`pnpm e2e:render-preview` 通过，后者为模拟 API。
- `docker compose --env-file .env.example -f backend/docker-compose.yml config -q` 通过。`docker compose --env-file deploy/.env.example -f compose.deploy.yaml config -q` 首次因示例中必填变量为空被拒，在进程内为 `DASHSCOPE_API_KEY`、`RSDP_AUTH_SECRET`、`POSTGRES_PASSWORD` 设置测试占位值后通过，未启动容器。
- 未执行真实收费生图、业务图片上传、真实账号验收或部署。

## 2026-12-30 退役旧异步生图协议

移除专用适配器、提交与轮询客户端、已停用的配置列表和启动环境变量。Nano Banana 使用 OpenAI 兼容中转，MiniMax 和百炼继续使用各自的协议。新版中转连接只读取现行的 OpenAI 地址及密钥。已保存的效果图和模型快照可继续查看，旧协议的未完成任务在查询或恢复时失败，不会转发至其他供应商或自动重新提交。

验证通过：Java 全量复跑 1,387 项，1,237 项通过、150 项跳过、0 失败。此前一轮与本改动无关的需求摘要并发合并测试出现一次调用次数断言失败，未修改其代码，随后全量复跑通过。两套 Compose 配置用占位值通过解析校验。效果图与组合任务用模拟测试覆盖旧协议的查询、下载和已完成结果读取。未调用真实供应商。
